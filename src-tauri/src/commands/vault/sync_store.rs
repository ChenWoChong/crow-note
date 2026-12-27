use super::{
    digest,
    replica::{Document, Result},
};
use rusqlite::{params, Connection, OptionalExtension};
use std::path::{Path, PathBuf};

pub struct Store(Connection);

#[derive(Default)]
pub struct Entry {
    pub seq: i64,
    pub base: Option<Document>,
    pub pending: Option<String>,
}

pub fn database(data: &Path, vault: &Path) -> Result<PathBuf> {
    // An iOS app upgrade can change the container UUID. Keep the same journal and Keychain account.
    let root = vault.canonicalize()?;
    let key = if cfg!(target_os = "ios")
        && root.ends_with(format!(
            "Documents/{}",
            crate::commands::vault::DEFAULT_VAULT_NAME
        ))
    {
        digest("ios-device")
    } else {
        digest(root.as_os_str().as_encoded_bytes())
    };
    Ok(data.join("sync").join(format!("{key}.sqlite")))
}

impl Store {
    // Checking status and deleting local notes must not create a sync database.
    pub fn existing(data: &Path, vault: &Path) -> Result<Option<Self>> {
        let path = database(data, vault)?;
        path.try_exists()?.then(|| Self::open(&path)).transpose()
    }

    pub fn open(path: &Path) -> Result<Self> {
        std::fs::create_dir_all(path.parent().ok_or("同步记录目录无效")?)?;
        let mut db = Connection::open(path)?;
        if db.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))? == 0 {
            let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            tx.execute_batch("
                CREATE TABLE IF NOT EXISTS targets(
                    slot INTEGER PRIMARY KEY, url TEXT UNIQUE NOT NULL, workspace TEXT NOT NULL,
                    cursor INTEGER DEFAULT 0, active INTEGER DEFAULT 0, remembered INTEGER DEFAULT 1,
                    manual INTEGER DEFAULT 0
                );
                CREATE UNIQUE INDEX IF NOT EXISTS one_active ON targets(active) WHERE active=1;
                CREATE TABLE IF NOT EXISTS records(
                    target INTEGER NOT NULL REFERENCES targets(slot), id TEXT NOT NULL,
                    seq INTEGER DEFAULT 0, base TEXT, pending TEXT, removed INTEGER DEFAULT 0,
                    PRIMARY KEY(target,id)
                );")?;
            if tx.table_exists(None, "profile")? {
                tx.execute_batch(
                    "
                    INSERT INTO targets(slot,url,workspace,cursor,active,remembered)
                        SELECT slot,url,workspace,cursor,active,active FROM profile;
                    INSERT INTO records(target,id,seq,base,pending,removed)
                        SELECT slot,id,seq,base,pending,removed FROM entries CROSS JOIN profile;
                    DROP TABLE entries;
                    DROP TABLE profile;",
                )?;
            }
            tx.pragma_update(None, "user_version", 1)?;
            tx.commit()?;
        }
        Ok(Self(db))
    }

    pub fn profile(&self) -> Result<Option<(String, String)>> {
        Ok(self
            .0
            .query_row(
                "SELECT url,workspace FROM targets WHERE active=1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?)
    }

    pub fn saved(&self) -> Result<Vec<(String, bool, bool)>> {
        let mut stmt = self.0.prepare(
            "SELECT url,active,manual FROM targets WHERE remembered=1 ORDER BY active DESC, slot",
        )?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn automatic(&self, key: &str) -> Result<Option<(String, i64)>> {
        Ok(self
            .0
            .query_row(
                "SELECT workspace,cursor FROM targets WHERE active=1 AND manual=0 AND url=?",
                [key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?)
    }

    pub fn known(&self, key: &str) -> Result<Option<(String, i64)>> {
        Ok(self
            .0
            .query_row(
                "SELECT workspace,cursor FROM targets WHERE remembered=1 AND url=?",
                [key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?)
    }

    #[cfg(test)]
    pub fn connect(&mut self, url: &str, workspace: &str, empty: bool) -> Result<()> {
        self.select(url, workspace, empty, false)
    }

    pub fn select(&mut self, url: &str, workspace: &str, empty: bool, manual: bool) -> Result<()> {
        let tx = self.0.transaction()?;
        tx.execute("UPDATE targets SET active=0 WHERE active=1", [])?;
        // A connection owns its own merge bases and pending deletes, even after A → B → A.
        tx.execute(
            "DELETE FROM records WHERE target IN
            (SELECT slot FROM targets WHERE url=?1 AND (workspace!=?2 OR ?3))",
            params![url, workspace, empty],
        )?;
        tx.execute(
            "INSERT INTO targets(url,workspace,active,manual) VALUES(?1,?2,1,?3)
            ON CONFLICT(url) DO UPDATE SET active=1,remembered=1,manual=excluded.manual,
            cursor=CASE WHEN workspace=excluded.workspace AND NOT ?4 THEN cursor ELSE 0 END,
            workspace=excluded.workspace",
            params![url, workspace, manual, empty],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn forget(&self, url: &str) -> Result<()> {
        self.0.execute(
            "UPDATE targets SET active=0, remembered=0 WHERE url=?",
            [url],
        )?;
        Ok(())
    }

    pub fn disconnect(&self) -> Result<()> {
        if let Some((url, _)) = self.profile()? {
            self.forget(&url)?;
        }
        Ok(())
    }

    pub fn set_manual(&self, manual: bool) -> Result<()> {
        self.0
            .execute("UPDATE targets SET manual=? WHERE active=1", [manual])?;
        Ok(())
    }

    pub fn cursor(&self) -> Result<i64> {
        Ok(self
            .0
            .query_row("SELECT cursor FROM targets WHERE active=1", [], |r| {
                r.get(0)
            })?)
    }

    pub fn advance(&self, cursor: i64) -> Result<()> {
        self.0
            .execute("UPDATE targets SET cursor=? WHERE active=1", [cursor])?;
        Ok(())
    }

    pub fn entry(&self, id: &str) -> Result<Entry> {
        let row = self
            .0
            .query_row("SELECT seq,base,pending FROM records WHERE target=(SELECT slot FROM targets WHERE active=1) AND id=?", [id], |r| {
                Ok((r.get(0)?, r.get::<_, Option<String>>(1)?, r.get(2)?))
            })
            .optional()?;
        let Some((seq, data, pending)) = row else {
            return Ok(Entry::default());
        };
        Ok(Entry {
            seq,
            base: data.as_deref().map(serde_json::from_str).transpose()?,
            pending,
        })
    }

    pub fn stage(&self, id: &str, hash: &str) -> Result<()> {
        self.0.execute(
            "INSERT INTO records(target,id,pending) VALUES((SELECT slot FROM targets WHERE active=1),?,?)
            ON CONFLICT(target,id) DO UPDATE SET pending=excluded.pending",
            [id, hash],
        )?;
        Ok(())
    }

    // A local permanent deletion can happen while the server is acknowledging a PUT.
    pub fn acknowledge(
        &self,
        id: &str,
        seq: i64,
        body: Option<&str>,
        keep_delete: bool,
    ) -> Result<()> {
        self.0.execute(
            "INSERT INTO records(target,id,seq,base) VALUES((SELECT slot FROM targets WHERE active=1),?,?,?)
            ON CONFLICT(target,id) DO UPDATE SET seq=excluded.seq, base=excluded.base,
            pending=NULL, removed=removed AND ?",
            params![id, seq, body, keep_delete],
        )?;
        Ok(())
    }

    // Never expose a checkpoint until its merge bases are durable.
    pub fn confirm<'a>(
        &self,
        writes: impl Iterator<Item = (&'a str, i64, Option<&'a str>)>,
        head: Option<i64>,
    ) -> Result<()> {
        let tx = self.0.unchecked_transaction()?;
        for (id, seq, body) in writes {
            self.acknowledge(id, seq, body, body.is_some())?;
        }
        if let Some(cursor) = head {
            self.advance(cursor)?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn deletions(&self) -> Result<Vec<String>> {
        let mut stmt = self
            .0
            .prepare("SELECT id FROM records WHERE target=(SELECT slot FROM targets WHERE active=1) AND removed=1 AND seq>0 AND base IS NOT NULL")?;
        let ids = stmt
            .query_map([], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(ids)
    }

    // If the filesystem refuses the removal, roll back its pending DELETE.
    pub fn record_deletion(
        &self,
        id: &str,
        remove: impl FnOnce() -> std::io::Result<()>,
    ) -> Result<()> {
        let tx = self.0.unchecked_transaction()?;
        tx.execute(
            "UPDATE records SET removed=1 WHERE id=? AND target=(SELECT slot FROM targets WHERE active=1)",
            [id],
        )?;
        remove()?;
        tx.commit()?;
        Ok(())
    }
}
