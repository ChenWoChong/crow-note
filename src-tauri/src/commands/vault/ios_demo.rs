//! Simulator-only library. Its location is fixed by the app, never by a selected vault.
use super::{now_millis, parse_note_markdown, serialize_note_markdown, ASSETS_DIR};
use std::{fs, io, path::Path};

pub(crate) fn prepare(app_data: &Path) -> io::Result<()> {
    let vault = app_data.join("Demo");
    if vault.try_exists()? {
        return Ok(());
    }
    fs::create_dir_all(app_data)?;
    let now = now_millis();
    let staging = app_data.join(format!(".demo-{now}"));
    fs::create_dir(&staging)?;

    // Age in minutes, file stem, tags and plain Markdown. Exercise the same parser as imports.
    let samples: &[(u64, &str, &[&str], &str)] = &[
        (24, "morning", &["生活", "随想"],
         "# 晨跑时听见的城市\n\n今天没戴耳机。想做一张**声音地图**，从家门口这条小路开始。\n\n1. 桥上，身后两声清脆的自行车铃。\n2. 早点铺揭开蒸笼，白汽冲出来的那一秒。\n3. 巷口的修车师傅在给轮胎打气。\n4. 河边，一个小朋友在学鸟叫。\n5. 进小区前，钥匙在口袋里响。\n\n下周同一个时间再跑一次，听听哪些声音还在。"),
        (107, "reading", &["阅读", "写作"],
         "合上书以后，能用自己的话讲给朋友听的那一段，才是我真正想留下的。\n\n下次读完一章，先不划线，试试写一封只有三句话的信。"),
        (189, "weekend", &["周末计划"],
         "# 周六去山里走走\n\n- [ ] 下载离线地图\n- [ ] 带上保温杯和两只橘子\n- [ ] 相机充电\n- [ ] 查一下返程的末班车\n- [x] 找到旧登山杖\n- [x] 订好去程的车票"),
        (1390, "interview", &["工作", "设计"],
         "# 把这次访谈里关于「找不到之前的记录」的反馈，整理成下一轮原型测试可以直接使用的问题\n\n不要问「你觉得搜索好用吗」。请对方找一条上个月记下来的地址，观察他先点标签、翻日期，还是直接搜路名。"),
        (1900, "bookshop", &["生活", "阅读"],
         "# 巷口的二手书店\n\n老板把书架最下面的一排留给了小朋友。他说，孩子能自己挑书，就愿意在这里多待一会儿。"),
        (2850, "logo", &["设计"],
         "# 乌鸦的侧影\n\n把羽毛的细节收掉，缩到很小时，眼睛和嘴喙之间的这道留白就很重要。\n\n![浅色图标](.crow-note/assets/crow.png)\n\n换到深色背景，再比较一下轮廓。\n\n![深色图标](.crow-note/assets/crow-dark.png)"),
        (13 * 1440, "writing", &["写作", "摄影/胶片"],
         "给下篇文章留一个开头。\n\n> 旧相机的最后一格胶卷，我一直舍不得按下快门。\n\n从那张没有拍下来的照片写起，试试第二人称。"),
        (39 * 1440, "reference", &["工作", "设计"],
         "# 移动端排版参考\n\n复查小屏幕的字号、行距和触控范围。\n\nhttps://developer.apple.com/design/human-interface-guidelines/typography"),
        (73 * 1440, "coffee", &["生活"],
         "# 手冲记录 · 花香更清楚了\n\n15 克豆子，225 克水，分三段注水。\n\n这次把磨度调粗了一格，放凉十分钟，柚子皮的味道比热的时候明显。下次只改水温，其他不动。"),
        (125 * 1440, "summer", &["周末计划", "生活"],
         "# 夏天的清单\n\n- [x] 骑车去海边\n- [x] 做一罐青梅糖浆\n- [x] 看一场露天电影"),
        (17200, "draft", &["工作"],
         "# 旧版会议提纲\n\n上周的讨论已经整理到了项目记录里。"),
    ];

    for &(minutes, id, labels, markdown) in samples {
        let filename = format!("{id}.md");
        let mut note = parse_note_markdown(&vault.join(&filename), markdown);
        note.id = format!("demo-{id}");
        note.created_at = now.saturating_sub(minutes * 60_000);
        note.updated_at = note.created_at;
        note.order = Some(-(note.created_at as i64));
        note.labels = labels.iter().map(|label| label.to_string()).collect();
        note.pinned = id == "morning";
        note.archived = id == "summer";
        note.trashed = id == "draft";
        note.is_checklist = note.content.starts_with("- [");
        match id {
            "bookshop" => note.color = "sand".into(),
            "coffee" => note.color = "clay".into(),
            "logo" => {
                let assets = Path::new(ASSETS_DIR);
                fs::create_dir_all(staging.join(assets))?;
                let icons: [(&str, &[u8]); 2] = [
                    ("crow.png", include_bytes!("../../../../public/crow.png")),
                    (
                        "crow-dark.png",
                        include_bytes!("../../../../public/crow-dark.png"),
                    ),
                ];
                for (name, image) in icons {
                    fs::write(staging.join(assets).join(name), image)?;
                }
            }
            _ => {}
        }
        fs::write(staging.join(filename), serialize_note_markdown(&note))?;
    }
    // Publish the complete library at once. A later launch never refills a user's empty library.
    fs::rename(staging, vault)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::vault::{ensure_default_vault, load_workspace};

    #[test]
    fn demo_is_isolated_and_never_repopulates_an_existing_directory() {
        let base = std::env::temp_dir().join(format!("crow-demo-{}", now_millis()));
        let device = ensure_default_vault(&base).unwrap();
        let app_data = base.join("application-support");
        let demo = app_data.join("Demo");
        prepare(&app_data).unwrap();
        let load = || load_workspace(demo.to_string_lossy().into_owned()).unwrap().notes;
        let notes = load();
        assert!(notes.len() > 8 && notes[0].pinned);
        assert!(notes[0].content.contains("**声音地图**"));
        assert!(notes.iter().any(|n| n.is_checklist));
        assert!(notes.iter().all(|n| n.reminder.is_none()));
        assert!(notes.iter().any(|n| n.archived));
        assert!(notes.iter().any(|n| n.trashed));
        let logo = notes.iter().find(|n| n.id == "demo-logo").unwrap();
        assert!(logo.images.is_empty());
        for file in ["crow.png", "crow-dark.png"] {
            let relative = format!("{ASSETS_DIR}/{file}");
            assert!(logo.content.contains(&format!("]({relative})")));
            assert!(demo.join(relative).is_file());
        }
        for note in notes {
            fs::remove_file(note.path).unwrap();
        }
        prepare(&app_data).unwrap();
        assert!(load().is_empty());
        assert!(fs::read_dir(device).unwrap().next().is_none());
        fs::remove_dir_all(base).unwrap();
    }
}
