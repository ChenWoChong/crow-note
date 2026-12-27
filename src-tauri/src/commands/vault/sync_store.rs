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
    let key = digest(vault.canonicalize()?.as_os_str().as_encoded_bytes());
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
        let db = Connection::open(path)?;
        db.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS profile(
              slot INTEGER PRIMARY KEY CHECK(slot=1), url TEXT, workspace TEXT, cursor INTEGER, active INTEGER
            );
            CREATE TABLE IF NOT EXISTS entries(
              id TEXT PRIMARY KEY, seq INTEGER DEFAULT 0, base TEXT, pending TEXT, removed INTEGER DEFAULT 0
            );",
        )?;
        Ok(Self(db))
    }

    pub fn profile(&self) -> Result<Option<(String, String)>> {
        Ok(self
            .0
            .query_row("SELECT url,workspace FROM profile WHERE active=1", [], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .optional()?)
    }

    pub fn connect(&mut self, url: &str, workspace: &str, empty: bool) -> Result<()> {
        let tx = self.0.transaction()?;
        // Even a deleted note leaves a head. A completely empty feed on
        // explicit reconnect means the server was rebuilt, even at the same URL.
        let resume = !empty
            && tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM profile WHERE workspace=?)",
                [workspace],
                |r| r.get::<_, bool>(0),
            )?;
        if resume {
            tx.execute("UPDATE profile SET url=?,active=1", [url])?;
        } else {
            tx.execute("DELETE FROM entries", [])?;
            tx.execute(
                "INSERT OR REPLACE INTO profile VALUES(1,?,?,0,1)",
                [url, workspace],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn disconnect(&self) -> Result<()> {
        self.0.execute("UPDATE profile SET active=0", [])?;
        Ok(())
    }

    pub fn cursor(&self) -> Result<i64> {
        Ok(self
            .0
            .query_row("SELECT cursor FROM profile", [], |row| row.get(0))?)
    }

    pub fn advance(&self, cursor: i64) -> Result<()> {
        self.0.execute("UPDATE profile SET cursor=?", [cursor])?;
        Ok(())
    }

    pub fn entry(&self, id: &str) -> Result<Entry> {
        let row = self
            .0
            .query_row("SELECT seq,base,pending FROM entries WHERE id=?", [id], |r| {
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
            "INSERT INTO entries(id,pending) VALUES(?,?)
            ON CONFLICT(id) DO UPDATE SET pending=excluded.pending",
            [id, hash],
        )?;
        Ok(())
    }

    // A local permanent deletion can happen while the server is acknowledging a PUT.
    pub fn acknowledge(&self, id: &str, seq: i64, body: Option<&str>, keep_delete: bool) -> Result<()> {
        self.0.execute(
            "INSERT INTO entries(id,seq,base) VALUES(?,?,?)
            ON CONFLICT(id) DO UPDATE SET seq=excluded.seq, base=excluded.base,
            pending=NULL, removed=removed AND ?",
            params![id, seq, body, keep_delete],
        )?;
        Ok(())
    }

    pub fn deletions(&self) -> Result<Vec<String>> {
        let mut stmt = self
            .0
            .prepare("SELECT id FROM entries WHERE removed=1 AND seq>0 AND base IS NOT NULL")?;
        let ids = stmt
            .query_map([], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(ids)
    }

    // If the filesystem refuses the removal, roll back its pending DELETE.
    pub fn record_deletion(&self, id: &str, remove: impl FnOnce() -> std::io::Result<()>) -> Result<()> {
        let tx = self.0.unchecked_transaction()?;
        tx.execute(
            "UPDATE entries SET removed=1 WHERE id=? AND EXISTS(SELECT 1 FROM profile WHERE active=1)",
            [id],
        )?;
        remove()?;
        tx.commit()?;
        Ok(())
    }
}
