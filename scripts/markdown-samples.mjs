// 每一档分别生成文字、代码、讲解配代码。长度按 Unicode 码点计算，包含 Markdown 标记和换行。
export const lengths = [
  8, 12, 16, 20, 24, 32, 40, 48, 64, 80,
  96, 120, 150, 180, 200, 240, 280, 320, 360, 400,
  450, 500, 550, 600, 650, 700, 750, 800, 900, 1000,
  1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900, 2000,
]

const shortNotes = [
  ['雨停了，去看海。', '`x += 1`', '按 `K` 暂停'],
  ['**买票**，别忘带水。', '`show(path)`', '刷新用 `reload`'],
  ['> 天亮就出发，沿着河岸往北走。', '```js\nload()\n```', '用 `save()` 保存草稿。'],
  ['- [x] 订船票\n- [ ] 带上雨伞', '```py\nprint(123)\n```', '清空。\n\n```js\nq="";\n```'],
  ['## 周日计划\n\n1. 去老码头\n2. 坐船回家', '```sql\nSELECT 1 + 2;\n```', '先查看工作目录吧。\n\n```sh\npwd\n```'],
  ['早班船改到 **八点**，~~七点~~ 的票可以在窗口办理退票。', '```js\nconst ids = [1, 2, 3];\n```', '统计全部线路总数。\n\n```py\nlen(routes)\n```'],
]

// 不同段落可独立阅读，长文能同时覆盖有章节和无章节的滚动。
const journal = [
  '小巷尽头有一家只卖早饭的铺子。老板用铅笔在纸袋上写下船班，说拿着这个去码头，沿途就有人替我指路。',
  '渡口的钟慢了七分钟。每天清晨，售票员都等对岸的灯亮起来，才把木牌翻到写着开航的那一面。',
  '我在旧车站寄出三张明信片，给家人的那张画了沿途的桥。等信到时，最窄的那座也许已经修好。',
  '雨落在铁皮屋顶，录音里只剩一片白噪声。重新戴上耳机，竟然能听清屋檐下两只麻雀争一粒米的声音。',
  '南堤的日落比地图上标的观景台好看。风吹开芦苇的时候，河面像被人从中间翻开的一本书。',
  '阿婆从菜篮里取出一串钥匙，打开废弃候车室的侧门。墙上还贴着二十年前的票价，儿童票一律半价。',
  '桥下有一条铺满碎石的小路，潮水退到最远时才看得见。穿过桥洞，鞋底沾的泥从深灰变成了浅黄。',
  '我试着给这一段路画张地图，第一遍记下街名，第二遍只画树。带着后一张出门，反倒没有走错路。',
  '那家书店把借书证夹在书里。上一个读者留下了一片银杏叶，叶柄正指着一句关于秋天的诗。',
  '街角的面包师每天会多烤两个小圆面包，留给搭第一班车进城的学生。我去得太晚，只拍到了空架子。',
  '灯塔的旋梯一共九十三级，最后一级格外高。推开顶层那扇窄门，迎面扑来的海风把帽子吹回了楼下。',
  '午后进山的公交只有两班。司机认识每一个等车的人，到了茶园还会停车，让大家下去灌满水壶。',
  '石阶边躺着一只橘猫。每当有游客停下来问路，它就先走几步，直到有人推开鱼铺的玻璃门。',
  '沿线最后一部公用电话还能拨通。听筒里有微弱的电流声，电话亭里贴着一张手绘的避雨地图。',
  '市集上卖花的人把一筐快谢的花送给了孩子。再往前走两个街口，就看见河水上漂着一排花瓣做的小船。',
  '朋友问我哪一张照片最像这座城。我选了洗衣店门口那排空椅子，椅背上还有太阳晒过的浅色印子。',
  '船上不报站。听见桅杆的绳索连响三次，靠窗的乘客便会收起报纸，把脚边的箱子挪到过道上。',
  '我们把自行车停在防波堤旁，等云层散开。远处的岛先露出山尖，很久之后才看见山脚下密密的白房子。',
  '山顶的气象站每隔十分钟记录一次风速。值班员递来一本厚册子，翻到去年今天，那一页写着大雪。',
  '返程时特意坐在车厢的另一侧。来时只记得隧道很长，回去才发现出口处有一棵开满白花的树。',
  '天黑得早，修鞋摊还亮着灯。师傅把一截断线缝进我的背包，叮嘱我下次出门别把水壶和相机放在一起。',
  '民宿的窗正对广场。凌晨五点，清洁车沿着石砖转了两圈，卖豆浆的小车恰好从刚扫过的地方经过。',
  '海边的旧影院每周放一场露天电影。风大的晚上，字幕随着幕布一起飘，坐在第一排的人笑得最响。',
  '夕阳照进了车窗。', '等风停。', '水面很静。', '听，汽笛响了。',
  '靠窗的座位上放着一张折好的报纸，翻开是昨天的航班表。有人用红笔圈出了早上六点半的那一班。',
  '我在小店里买了一袋盐渍青梅。店员说，含着一颗坐船就不会晕。我留了几颗，想在回去的路上试试。',
  '码头边有一面失物墙。有人把捡来的单只手套夹在晾衣绳上，按颜色从浅到深排成了一道彩虹。',
]

const formats = [
  '# 沿河散步\n\n## 清晨的码头\n\n雾里看不到对岸，只听见船笛一长两短。\n\n### 水位记录\n\n木桩露出了第三条刻线。',
  '## 换乘方案\n\n1. 乘 4 路到东站\n   - 工作日走北门\n   - 周末走西门\n2. 步行到轮渡口\n3. 上船后保留票根',
  '## 两日开销\n\n| 项目 | 数量 | 小计 |\n| :--- | :---: | ---: |\n| 船票 | 2 张 | ¥36 |\n| 热茶 | 1 壶 | ¥8 |\n| 合计 | | **¥44** |',
  '> 问路时，老人说往有风的方向走。\n>\n> > 风停了怎么办？\n>\n> 那就坐下来等一班船。',
  '## 打包清单\n\n- [x] 下载离线地图\n- [ ] 补两节电池\n- [ ] 带好学生证\n  - [x] 核对有效期',
  '门牌上写着 **码头**、*Pier*、桟橋、부두，背面还有手写的 مرحبًا 和一个小小的指南针 🧭。',
  '计划从 ~~旧站~~ 改到 <u>西门</u> 集合。**最后一班** 在 *日落之前* 开走，迟到的人请走沿河步道。',
  '## 便签\n\n售票处 https://example.org/tickets?from=A&to=B 和 [时刻表](https://example.org/ferry#sunset) 都要收藏。\n\n---\n\n备用地址 <https://example.net/>',
  '诗抄一则  \n晚风把帆吹向远山，  \n我把灯留给回来的船。',
  '#### 旧地图\n\n##### 比例尺\n\n###### 手写批注\n\n一厘米约等于两公里，桥边的虚线表示季节性通道。',
  '![港口标记](./crow-sample.png "小乌鸦")\n\n这只乌鸦是我们在地图上标记集合点的图案。',
  '集合地点见[手绘地图][map]，走错就回到起点。\n\n[map]: https://example.org/map "河口步道"',
  '咖啡馆的招牌上写着 Café，票据上却是 Cafe\u0301。两种写法贴在一起，肉眼很难分辨。',
  '## 徒步小记\n\n起点 → 堤岸 → 观景台 → 老街 → 终点。全程 7.5 km，爬升 240 m。途中喝了两壶水。',
  '记录编号 WALK-' + 'NorthBankToOldPier'.repeat(9) + '，这是导出时没有换行的原始文件名。',
  '渡船停航了。', '北风三级。', '明早见。', '起雾了。', '放晴。', '走！',
]

// 语言、说明和代码成对维护，混排时说明始终紧挨对应的代码。
const recipes = [
  ['js', '读取最近的三条记录。', 'notes.slice(0, 3);'],
  ['ts', '只保留有标题的笔记，再去掉首尾空白。', `function titles(notes: { title?: string }[]): string[] {
  return notes.map(n => n.title?.trim() ?? "").filter(Boolean)
}`],
  ['python', '按标签统计出现次数，取最常见的三项。', `from collections import Counter

labels = ["随笔", "代码", "随笔", "旅行"]
counts = Counter(labels)
for tag, total in counts.most_common(3):
    print(f"{tag}: {total}")`],
  ['rust', '按字符截取摘要，中文和表情都要保留。', `fn preview(text: &str, limit: usize) -> String {
    text.chars().take(limit).collect()
}

assert_eq!(preview("读书📚笔记", 3), "读书📚");`],
  ['go', '遍历标题，跳过空字符串。', `func nonEmpty(titles []string) []string {
    var result []string
    for _, title := range titles {
        if title != "" {
            result = append(result, title)
        }
    }
    return result
}`],
  ['sql', '按修改时间倒序取最近十篇，时间相同再按编号排序。', `SELECT id, title, updated_at
FROM notes
WHERE archived = FALSE AND trashed = FALSE
ORDER BY updated_at DESC, id ASC
LIMIT 10;`],
  ['js', '合并两个标签数组，保留首次出现的顺序。', `const user = ["日记", "读书"]
const saved = ["读书", "项目"]
const merged = [...new Set([...user, ...saved])]
console.log(merged.join(" / "))`],
  ['json', '检查带引号的标题、空值和嵌套数组。', JSON.stringify({ title: '小记 "第一天"', labels: ['行程', '🚋'], draft: null, views: [{ mode: 'grid' }] }, null, 2)],
  ['yaml', '切换视图时保留列宽和排序偏好。', 'view: split\nsidebar:\n  width: 196\n  collapsed: false\nsort:\n  - pinned\n  - updatedAt'],
  ['css', '让正文换行，代码区单独横向滚动。', '.note {\n  overflow-wrap: anywhere;\n}\n\n.note pre {\n  overflow-x: auto;\n  white-space: pre;\n}'],
  ['html', '用原生折叠块展示摘要和正文。', '<details open>\n  <summary>今日阅读</summary>\n  <p>书签停在第 <strong>42</strong> 页。</p>\n</details>'],
  ['bash', '列出当前目录下的笔记，文件名可以包含空格。', 'for file in ./*.md; do\n  [ -f "$file" ] && printf "%s\\n" "$file"\ndone'],
  ['diff', '空标题时回退到正文的前五个字。', '-const name = note.title\n+const name = note.title || [...note.content].slice(0, 5).join("")'],
  ['java', '按行拆分文本并统计非空行。', 'long count = text.lines()\n    .map(String::trim)\n    .filter(line -> !line.isEmpty())\n    .count();'],
  ['cpp', '保留最早出现的标题。', 'std::set<std::string> seen;\nfor (const auto& title : titles) {\n    if (seen.insert(title).second) {\n        std::cout << title << "\\n";\n    }\n}'],
  ['swift', '列出文件名并忽略大小写匹配扩展名。', 'let files = ["早晨.md", "Notes.MD", "photo.png"]\nlet notes = files.filter { $0.lowercased().hasSuffix(".md") }'],
  ['ruby', '将重复标签分组。', '%w[coffee tea coffee].tally'],
  ['toml', '设置保存间隔。', '[editor]\nautosave_ms = 450'],
  ['md', '保留内层代码围栏和行内代码。', '## 示例\n\n先执行 `run()`。\n\n```js\nrun()\n```'],
  ['js', '查找行首的 Markdown 标题。', String.raw`const heading = /^(#{1,6})\s+(.+)$/gm`],
  ['sql', '统计总数。', 'SELECT COUNT(*) FROM notes;'],
  ['sh', '显示当前分支名。', 'git branch --show-current'],
  ['python', '去掉空白。', 'name.strip()'],
  ['js', '查看标题。', 'console.log(title)'],
  ['', '确认输出顺序。', '读入 → 排序 → 写入'],
  ['js', '关闭面板。', 'close()'],
  ['sh', '列出文件。', 'ls'],
  ['sh', '显示日期。', 'date'],
  ['py', '求和。', 'sum(xs)'],
  ['js', '取反。', '!ok'],
  ['js', '在 `title` 中原样保留符号，**不要**解析成标题或链接。', 'const title = "# 标题 **加粗** [链接](./readme.md)"'],
  ['text', '超长日志行应能横向滚动。', 'INFO export path=/archive/' + 'weekly-notes/'.repeat(18) + 'summary.md'],
  ['mermaid', '记录从草稿到正式笔记的流程。', 'flowchart LR\n  A[草稿] -->|保存| B[笔记]\n  B -->|归档| C[归档箱]'],
  ['js', '> 示例中的两个空格需要保留。', 'const line = "  记得缩进"\nconsole.log(line.trimStart())'],
  ['python', '1. 打开文件。\n2. 按行读取，保留行号。', 'with open("notes.md", encoding="utf-8") as f:\n    for i, line in enumerate(f, 1):\n        print(i, line.rstrip())'],
]

function snippet([lang, description, code], mixed, headings) {
  const fence = code.includes('```') ? '````' : '```'
  const block = [fence + lang, code, fence].join('\n')
  if (!mixed) return block
  const heading = headings && lang ? `## ${lang}\n\n` : ''
  return `${heading}${description}\n\n${block}`
}

// 从完整段落中挑出正好能拼到目标长度的一组。倒序遍历确保每段最多使用一次。
function compose(blocks, size, offset, separator = '\n\n') {
  const choices = new Array(size + 1)
  choices[0] = ''
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[(i + offset) % blocks.length]
    const width = [...block].length
    for (let n = size - width; n >= 0; n--) {
      const total = n + width + (n ? separator.length : 0)
      if (choices[n] !== undefined && total <= size && choices[total] === undefined) {
        choices[total] = n ? choices[n] + separator + block : block
      }
    }
    if (choices[size]) return choices[size]
  }
  throw new Error(`缺少能组成 ${size} 字符的完整段落`)
}

function longCode(size) {
  // 整篇只有一个代码块，包含长行、中文字符串和缩进。
  const start = '```js\nconst entries = [\n'
  const end = '\n]\nconsole.table(entries.map(({ id, text }) => ({ id, length: [...text].length })))\n```'
  const rows = journal.map((text, id) => `  { id: ${id}, text: ${JSON.stringify(text)} },`)
  return start + compose(rows, size - start.length - end.length, 0, '\n') + end
}

export function bodies(index) {
  if (shortNotes[index]) return shortNotes[index]
  const size = lengths[index]
  const prose = size === 1000
    ? compose(journal, size, index, '')
    : compose([...formats, ...journal], size, index * 7)
  const code = size === 1500
    ? longCode(size)
    : compose(recipes.map(r => snippet(r, false)), size, index * 13)
  const mixed = compose(recipes.map(r => snippet(r, true, size >= 500)), size, index * 11)
  return [prose, code, mixed]
}
