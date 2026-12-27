import XCTest

final class CrowNoteUITests: XCTestCase {
    let app = XCUIApplication()

    override func setUpWithError() throws {
        continueAfterFailure = false
        try XCTSkipUnless(ProcessInfo.processInfo.environment["SIMULATOR_DEVICE_NAME"]?.hasPrefix("Crow Note QA") == true,
                          "请在专用的 Crow Note QA 模拟器上运行，避免改动个人笔记。")
        XCUIDevice.shared.orientation = .portrait
        // The simulator can block the main thread mirroring system logs into XCTest's pipe.
        app.launchEnvironment["OS_ACTIVITY_MODE"] = "disable"
        app.launchEnvironment["OS_ACTIVITY_DT_MODE"] = "NO"
        launchWorkspace()
    }

    // A cold WKWebView can take longer to populate its accessibility tree than
    // an in-app transition. Wait for the workspace before querying its drafts.
    func launchWorkspace() {
        app.launch()
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 30))
    }

    func capture(_ name: String) {
        let image = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        image.name = name
        image.lifetime = .keepAlways
        add(image)
    }

    func keyboard() -> XCUIElement {
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 5))
        let welcome = app.buttons.matching(NSPredicate(format: "label IN %@", ["Continue", "继续"])).firstMatch
        if welcome.exists { welcome.tap() }
        return keyboard
    }

    // XCTest can briefly hide and restore the software keyboard during typeText.
    // Wait for the control to move above the keys before measuring or tapping it.
    func waitForKeyboardLayout(_ bottomControl: XCUIElement) {
        let keys = app.keyboards.firstMatch
        let ready = NSPredicate { _, _ in
            guard keys.exists, keys.frame.height > 100, bottomControl.exists else { return false }
            let gap = keys.frame.minY - bottomControl.frame.maxY
            return gap >= -1 && gap < 90
        }
        wait(for: [expectation(for: ready, evaluatedWith: bottomControl)], timeout: 8)
    }

    func control(_ label: String) -> XCUIElement {
        app.descendants(matching: .any).matching(
            NSPredicate(format: "label == %@ AND (elementType == %d OR elementType == %d)",
                        label, XCUIElement.ElementType.button.rawValue, XCUIElement.ElementType.switch.rawValue)
        ).firstMatch
    }

    func tap(_ label: String, file: StaticString = #filePath, line: UInt = #line) {
        let button = control(label)
        XCTAssertTrue(button.exists || button.waitForExistence(timeout: 5), "找不到控件 \(label)", file: file, line: line)
        button.tap()
    }

    func point(_ x: CGFloat, _ y: CGFloat) -> XCUICoordinate {
        app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y))
    }

    func pinned(_ x: CGFloat = 0.5, _ y: CGFloat = 0.38) -> XCUICoordinate {
        let row = app.buttons.matching(NSPredicate(format: "label CONTAINS '晨跑' OR label CONTAINS '蒸笼'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 8))
        return row.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y))
    }

    func testMarkdownFormatSheets() {
        tap("新建笔记")
        _ = keyboard()
        let title = "River" + String(Int.random(in: 10000...99999))
        app.typeText(title)
        waitForKeyboardLayout(control("格式"))
        tap("格式")
        tap("段落样式")
        XCTAssertTrue(control("标题 3").waitForExistence(timeout: 4))
        capture("ParagraphStyles")
        tap("标题 3")
        _ = keyboard()
        app.typeText("\nTrail")
        waitForKeyboardLayout(control("收起键盘"))
        XCTAssertTrue(control("更多格式").isHittable)
        tap("更多格式")
        XCTAssertTrue(control("附件").waitForExistence(timeout: 4))
        XCTAssertTrue(control("插入表格").exists)
        capture("FormatMenu")
        tap("任务列表")
        XCTAssertTrue(control("标记为已完成").waitForExistence(timeout: 5))
        _ = keyboard()
        app.typeText("\nStation")
        waitForKeyboardLayout(control("收起键盘"))
        tap("上移任务")
        tap("收起键盘")
        let body = app.textViews.element(boundBy: 1)
        let text = body.value as? String ?? ""
        XCTAssertTrue(text.contains(title))
        guard let station = text.range(of: "Station"), let trail = text.range(of: "Trail") else {
            XCTFail("未能连续写入两个任务")
            return
        }
        XCTAssertLessThan(station.lowerBound, trail.lowerBound)
        capture("TaskOrder")
        tap("保存")
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS %@", title))
            .firstMatch.waitForExistence(timeout: 6))
    }

    func testInlineCapture() {
        let text = "Notebook" + String(Int.random(in: 1000...9999)) + "0"
        let field = app.textViews.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["保存速记"].isEnabled)
        field.tap()
        _ = keyboard()
        let send = app.buttons["保存速记"]
        waitForKeyboardLayout(send)
        app.typeText(text)
        waitForKeyboardLayout(send)
        XCTAssertEqual((field.value as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), text)
        for label in ["速记标签", "速记添加图片", "速记格式", "无序列表", "有序列表", "保存速记"] {
            let item = control(label)
            XCTAssertTrue(item.isHittable, label)
            XCTAssertGreaterThanOrEqual(min(item.frame.width, item.frame.height), 44, label)
        }
        tap("速记格式")
        tap("粗体")
        app.typeText("Today")
        waitForKeyboardLayout(send)
        XCTAssertTrue((field.value as? String)?.contains(text + "Today") == true)
        XCTAssertTrue(app.keyboards.firstMatch.exists)
        capture("QuickKeyboard")
        tap("速记格式")
        tap("收起速记键盘")
        tap("速记标签")
        tap("写作")
        tap("完成")
        capture("QuickDraft")
        app.terminate()
        launchWorkspace()
        tap("继续草稿")
        let body = app.textViews.element(boundBy: 1)
        XCTAssertTrue(body.waitForExistence(timeout: 6))
        XCTAssertTrue((body.value as? String)?.contains(text + "Today") == true)
        XCTAssertTrue(control("#写作").exists)
        tap("返回列表")
        tap("保存速记")
        let matches = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", text))
        XCTAssertTrue(matches.firstMatch.waitForExistence(timeout: 6))
        app.terminate()
        app.launch()
        XCTAssertTrue(matches.firstMatch.waitForExistence(timeout: 10))
        XCTAssertEqual(matches.count, 1)
        XCTAssertFalse(app.buttons["继续草稿"].exists)
    }

    func testInlineBulletsAndTasks() {
        let field = app.textViews.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        field.tap()
        _ = keyboard()
        tap("无序列表")
        let token = "Forest" + String(Int.random(in: 10000...99999))
        app.typeText(token + "\nCedar\nMoonlight\n[ ] Visit")
        waitForKeyboardLayout(app.buttons["保存速记"])
        let task = control("标记为已完成")
        XCTAssertTrue(task.waitForExistence(timeout: 4))
        XCTAssertGreaterThanOrEqual(min(task.frame.width, task.frame.height), 44)
        task.tap()
        XCTAssertTrue(control("标记为未完成").waitForExistence(timeout: 4))
        capture("MixedTasks")
        tap("保存速记")
        app.terminate()
        launchWorkspace()
        let row = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", token)).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 6))
        let words = row.label.split(whereSeparator: \.isWhitespace).filter { $0.first?.isLetter == true }
        XCTAssertEqual(words.joined(separator: " "), "\(token) Cedar Moonlight Visit")
        row.tap()
        XCTAssertTrue(control("标记为未完成").waitForExistence(timeout: 4))
        tap("返回列表")
    }

    func testInlineListAndScroll() {
        let field = app.textViews.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        field.tap()
        _ = keyboard()
        tap("有序列表")
        let token = "Ledger" + String(Int.random(in: 10000...99999))
        app.typeText(token + "\nSunlight\nRiver")
        waitForKeyboardLayout(app.buttons["保存速记"])
        capture("QuickList")
        tap("保存速记")
        let row = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", token)).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 6))
        let expected = "1. \(token) 2. Sunlight 3. River"
        XCTAssertEqual(row.label.split(whereSeparator: \.isWhitespace).joined(separator: " "), expected)
        app.terminate()
        launchWorkspace()
        XCTAssertTrue(row.waitForExistence(timeout: 6))
        XCTAssertEqual(row.label.split(whereSeparator: \.isWhitespace).joined(separator: " "), expected)
        point(0.5, 0.78).press(forDuration: 0.05, thenDragTo: point(0.5, 0.24))
        XCTAssertTrue(app.buttons["新建笔记"].waitForExistence(timeout: 5))
        XCTAssertLessThan(app.buttons["新建笔记"].frame.maxY, app.frame.height)
        XCTAssertGreaterThan(app.buttons["新建笔记"].frame.minY, app.frame.height * 0.7)
        capture("ScrolledCapture")
        tap("新建笔记")
        _ = keyboard()
        tap("返回列表")
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 5))
    }

    func testInlineLongTextAndExpand() {
        let token = "Paper" + String(Int.random(in: 10000...99999))
        let field = app.textViews.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        field.tap()
        _ = keyboard()
        let paragraph = (1...17).map { "Line \($0)" }.joined(separator: "\n") + "\n" + token
        app.typeText(paragraph)
        let send = app.buttons["保存速记"]
        waitForKeyboardLayout(send)
        XCTAssertTrue(send.isHittable)
        let count = app.staticTexts[String(paragraph.filter { !$0.isWhitespace }.utf16.count)]
        XCTAssertTrue(count.waitForExistence(timeout: 4))
        XCTAssertLessThanOrEqual(count.frame.height, 24)
        XCTAssertLessThanOrEqual(count.frame.maxX, send.frame.minX + 1)
        XCTAssertGreaterThanOrEqual(control("放大编辑").frame.minX, 0)
        capture("LongQuick")
        tap("放大编辑")
        XCTAssertTrue(app.buttons["返回列表"].waitForExistence(timeout: 5))
        _ = keyboard()
        app.typeText("Tail")
        let body = app.textViews.element(boundBy: 1)
        XCTAssertTrue((body.value as? String)?.contains(token + "Tail") == true)
        tap("保存")
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 5))
        tap("搜索")
        _ = keyboard()
        app.typeText(token)
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS 'Line 1'")).firstMatch.waitForExistence(timeout: 5))
        tap("返回")
    }

    func settings() {
        tap("打开导航")
        tap("设置")
        XCTAssertTrue(app.buttons["管理标签"].waitForExistence(timeout: 5))
    }

    func testNewDraftAndSave() {
        let text = "River" + String(Int.random(in: 10000...99999))
        tap("新建笔记")
        XCTAssertTrue(app.buttons["返回列表"].waitForExistence(timeout: 5))
        capture("New")
        _ = keyboard()
        app.typeText(text)
        tap("返回列表")
        XCTAssertTrue(app.buttons["继续草稿"].waitForExistence(timeout: 5))
        app.terminate()
        launchWorkspace()
        tap("继续草稿")
        XCTAssertTrue(app.buttons["保存"].waitForExistence(timeout: 5))
        XCTAssertTrue((app.textViews.element(boundBy: 1).value as? String)?.contains(text) == true)
        tap("保存")
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 5))
        capture("NewSaved")
        XCTAssertFalse(app.buttons["继续草稿"].exists)
        app.terminate()
        app.launch()
        XCTAssertTrue(app.buttons[text].waitForExistence(timeout: 15))
    }

    func testPreferencesAndLibrary() {
        let text = "Local" + String(Int.random(in: 10000...99999))
        settings()
        capture("Settings")
        tap("深色")
        capture("DarkSettings")
        tap("本机库")
        XCTAssertTrue(app.staticTexts["记下第一个想法"].waitForExistence(timeout: 5))
        capture("EmptyLibrary")
        app.terminate()
        app.launch()
        XCTAssertTrue(app.staticTexts["记下第一个想法"].waitForExistence(timeout: 15))
        tap("新建笔记")
        _ = keyboard()
        app.typeText(text)
        tap("保存")
        XCTAssertTrue(app.buttons[text].waitForExistence(timeout: 5))
        app.terminate()
        app.launch()
        XCTAssertTrue(app.buttons[text].waitForExistence(timeout: 15))
        capture("LocalNote")
        settings()
        XCTAssertEqual(control("深色").value as? String, "1")
        capture("ReopenedSettings")
        tap("演示库")
        XCTAssertTrue(app.buttons["新建笔记"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons[text].exists)
        capture("DarkHome")
        settings()
        tap("跟随系统")
        tap("返回首页")
    }

    func testBatchEditsAndUndo() {
        let work = app.buttons.matching(NSPredicate(format: "label == '#工作'"))
        XCTAssertTrue(work.firstMatch.waitForExistence(timeout: 6))
        let count = work.count
        pinned().press(forDuration: 0.72)
        tap("多选笔记")
        XCTAssertTrue(app.staticTexts["已选 1 条笔记"].waitForExistence(timeout: 5))
        tap("选择 周六去山里走走")
        XCTAssertTrue(app.staticTexts["已选 2 条笔记"].waitForExistence(timeout: 4))
        capture("Batch")
        for label in ["置顶", "标签", "背景色", "归档", "回收站"] {
            let frame = control(label).frame
            XCTAssertGreaterThanOrEqual(min(frame.width, frame.height), 44, label)
            XCTAssertLessThanOrEqual(frame.maxY, bottomLimit + 1, label)
        }
        tap("标签")
        tap("工作")
        capture("BatchLabels")
        tap("应用")
        XCTAssertTrue(control("撤销").waitForExistence(timeout: 5))
        XCTAssertEqual(work.count, count + 2)
        tap("撤销")
        let restored = NSPredicate { _, _ in work.count == count }
        wait(for: [expectation(for: restored, evaluatedWith: app)], timeout: 5)
        tap("全部笔记，排序与操作")
        tap("多选笔记")
        tap("全选")
        XCTAssertTrue(app.buttons["取消全选"].waitForExistence(timeout: 4))
        tap("取消全选")
        XCTAssertFalse(control("归档").isEnabled)
        tap("选择 周六去山里走走")
        tap("背景色")
        tap("薄荷绿")
        tap("撤销")
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 5))
    }

    func testBatchFilteredTrashAndArchive() {
        tap("搜索")
        tap("图片")
        tap("筛选")
        tap("#设计")
        tap("查看 1 条结果")
        tap("多选笔记")
        tap("全选")
        XCTAssertTrue(app.staticTexts["已选 1 条笔记"].waitForExistence(timeout: 5))
        tap("回收站")
        capture("BatchTrash")
        tap("取消")
        XCTAssertTrue(app.staticTexts["已选 1 条笔记"].exists)
        tap("回收站")
        tap("移至回收站")
        XCTAssertTrue(app.buttons["清除搜索条件"].waitForExistence(timeout: 5))
        tap("撤销")
        XCTAssertTrue(control("预览图片 1").waitForExistence(timeout: 5))
        for label in ["归档", "置顶"] {
            tap("多选笔记")
            tap("全选")
            tap(label)
            tap("撤销")
            XCTAssertTrue(control("预览图片 1").waitForExistence(timeout: 5))
        }
        tap("返回")
        tap("打开导航")
        tap("回收站")
        tap("回收站，排序与操作")
        XCTAssertFalse(control("多选笔记").exists)
        tap("关闭")
        tap("返回全部笔记")
    }

    // Portrait fixtures are either a Home-button SE or an edge-to-edge Pro.
    var bottomLimit: CGFloat { app.frame.maxY - (app.frame.height > 800 ? 34 : 0) }

    func testBottomOfFeed() {
        let last = app.buttons.matching(NSPredicate(format: "label CONTAINS '手冲记录'")).firstMatch
        XCTAssertTrue(last.waitForExistence(timeout: 5))
        let labels = app.buttons.matching(NSPredicate(format: "label == '#生活'"))
        XCTAssertGreaterThan(labels.count, 0)
        let tag = labels.element(boundBy: labels.count - 1)
        for _ in 0..<5 {
            if tag.isHittable { break }
            app.swipeUp(velocity: .fast)
        }
        XCTAssertTrue(tag.isHittable)
        let create = app.buttons["新建笔记"]
        XCTAssertTrue(create.isHittable)
        XCTAssertLessThanOrEqual(create.frame.maxY, bottomLimit + 1)
        XCTAssertLessThanOrEqual(tag.frame.maxY, create.frame.minY)
        let before = last.frame.minY
        capture("EndOfFeed")
        last.tap()
        XCTAssertTrue(app.buttons["返回列表"].waitForExistence(timeout: 5))
        tap("返回列表")
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 5))
        XCTAssertTrue(tag.isHittable)
        XCTAssertEqual(last.frame.minY, before, accuracy: 3)
        tap("新建笔记")
        let keys = keyboard()
        tap("返回列表")
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 5))
        XCTAssertTrue(keys.waitForNonExistence(timeout: 5))
        capture("EndAfterKeyboard")
        XCTAssertEqual(last.frame.minY, before, accuracy: 3)
        XCTAssertTrue(tag.isHittable)
    }

    func testCalendarNavigation() {
        tap("打开导航")
        XCTAssertTrue(control("记录日历").waitForExistence(timeout: 5))
        capture("Activity")
        tap("记录日历")
        tap("上个月")
        XCTAssertTrue(control("回到本月").isEnabled)
        tap("回到本月")
        XCTAssertFalse(control("下个月").isEnabled)
        let dates = app.buttons.matching(NSPredicate(format: "label ENDSWITH '条笔记' AND enabled == true"))
        if !dates.firstMatch.exists { tap("上个月") }
        let first = dates.firstMatch
        XCTAssertTrue(first.waitForExistence(timeout: 6))
        XCTAssertGreaterThanOrEqual(min(first.frame.width, first.frame.height), 44)
        let date = String(first.label.prefix(10))
        capture("Calendar")
        first.tap()
        let filter = "移除筛选 " + date
        XCTAssertTrue(control(filter).waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["清除搜索条件"].exists)
        capture("DayNotes")
        tap(filter)
        XCTAssertTrue(app.buttons["保存速记"].waitForExistence(timeout: 5))
    }

    func testCardExpansionAndMenu() {
        XCTAssertTrue(app.buttons["展开"].firstMatch.waitForExistence(timeout: 10))
        capture("ReadingHome")
        tap("展开")
        XCTAssertTrue(control("收起").waitForExistence(timeout: 4))
        capture("Expanded")
        tap("收起")
        pinned().press(forDuration: 0.7)
        XCTAssertTrue(control("编辑").waitForExistence(timeout: 5))
        XCTAssertFalse(app.staticTexts["已复制"].exists)
        tap("编辑")
        XCTAssertTrue(app.buttons["返回列表"].waitForExistence(timeout: 5))
        _ = keyboard()
        capture("MenuEdit")
        tap("完成")
        pinned().press(forDuration: 0.7)
        XCTAssertTrue(control("标签").waitForExistence(timeout: 4))
        XCTAssertFalse(control("设置提醒").exists)
        tap("标签")
        XCTAssertTrue(app.textFields["标签名称"].waitForExistence(timeout: 4))
        tap("关闭")
        tap("完成")
        tap("搜索")
        tap("清单")
        tap("展开剩余 2 项")
        XCTAssertTrue(control("订好去程的车票").waitForExistence(timeout: 5))
        capture("ExpandedTasks")
        tap("收起")
        XCTAssertFalse(control("订好去程的车票").exists)
        tap("返回")
    }

    func testPhotoGallery() {
        tap("打开筛选")
        tap("图片")
        tap("#设计")
        tap("查看 1 条结果")
        tap("预览图片 1")
        XCTAssertTrue(app.images["笔记图片"].waitForExistence(timeout: 5))
        XCTAssertFalse(control("移除图片").exists)
        tap("放大图片")
        capture("GalleryZoom")
        tap("还原大小")
        point(0.8, 0.5).press(forDuration: 0.1, thenDragTo: point(0.2, 0.5))
        XCTAssertTrue(app.staticTexts["2 / 2"].waitForExistence(timeout: 4))
        capture("Gallery")
        tap("上一张")
        XCTAssertTrue(app.staticTexts["1 / 2"].waitForExistence(timeout: 4))
        tap("关闭")
        XCTAssertTrue(control("移除筛选 图片").exists)
    }

    func testListViewAndReturn() {
        let switcher = control("列表视图")
        XCTAssertTrue(switcher.waitForExistence(timeout: 5))
        XCTAssertGreaterThanOrEqual(min(switcher.frame.height, switcher.frame.width), 44)
        switcher.tap()
        XCTAssertTrue(control("卡片视图").waitForExistence(timeout: 5))
        XCTAssertFalse(control("编辑笔记").exists)
        capture("NoteIndex")
        app.terminate()
        launchWorkspace()
        XCTAssertFalse(control("编辑笔记").exists)
        pinned().tap()
        XCTAssertTrue(app.buttons["返回列表"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.keyboards.firstMatch.exists)
        tap("返回列表")
        tap("卡片视图")
        let edit = control("编辑笔记")
        XCTAssertTrue(edit.waitForExistence(timeout: 5))
        XCTAssertTrue(edit.isHittable)
        edit.tap()
        _ = keyboard()
        waitForKeyboardLayout(control("收起键盘"))
        tap("完成")
        XCTAssertTrue(control("打开导航").waitForExistence(timeout: 6))
    }

    func testFeedGroupOrderAndKeyboardHelp() {
        tap("列表视图")
        // First unpinned row in the demo. Read its current label so that
        // earlier capture tests can add notes without changing this test.
        let menus = app.buttons.matching(NSPredicate(format: "label == '更多操作'"))
        let first = menus.element(boundBy: 1)
        let second = menus.element(boundBy: 2)
        XCTAssertTrue(second.waitForExistence(timeout: 6))
        let y = first.frame.midY
        let row = app.buttons.allElementsBoundByIndex.first {
            $0.frame.contains(CGPoint(x: app.frame.midX, y: y)) && !$0.label.isEmpty
        }
        guard let title = row?.label else { return XCTFail("无法定位第一条未固定笔记") }
        first.tap()
        let down = control("下移笔记")
        XCTAssertTrue(down.waitForExistence(timeout: 5))
        XCTAssertFalse(control("上移笔记").isEnabled)
        XCTAssertGreaterThanOrEqual(down.frame.height, 44)
        capture("NoteOrder")
        down.tap()
        let moved = app.buttons[title]
        let below = NSPredicate { _, _ in moved.exists && moved.frame.midY > y + 20 }
        wait(for: [expectation(for: below, evaluatedWith: moved)], timeout: 6)
        second.tap()
        tap("上移笔记")
        let original = NSPredicate { _, _ in moved.exists && abs(moved.frame.midY - y) < 3 }
        wait(for: [expectation(for: original, evaluatedWith: moved)], timeout: 6)
        tap("卡片视图")
        settings()
        tap("外接键盘")
        XCTAssertTrue(app.staticTexts["前后浏览笔记"].waitForExistence(timeout: 5))
        capture("PhoneKeys")
        tap("关闭")
        tap("返回首页")
    }

    func testFeedSortingAndFilters() {
        XCTAssertTrue(app.buttons["保存速记"].waitForExistence(timeout: 10))
        point(0.5, 0.78).press(forDuration: 0.05, thenDragTo: point(0.5, 0.24))
        XCTAssertTrue(app.buttons["保存速记"].waitForNonExistence(timeout: 5))
        tap("全部笔记，排序与操作")
        capture("Sort")
        tap("最近创建")
        XCTAssertTrue(app.buttons["保存速记"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["保存速记"].isHittable)
        tap("全部笔记，排序与操作")
        XCTAssertTrue(control("最近创建").isSelected || control("最近创建").value as? String == "1")
        tap("刷新")
        XCTAssertTrue(app.staticTexts["已刷新"].waitForExistence(timeout: 4))
        tap("打开筛选")
        tap("近 7 天")
        tap("图片")
        tap("#设计")
        tap("查看 1 条结果")
        XCTAssertTrue(control("移除筛选 图片").waitForExistence(timeout: 5))
        capture("FilteredFeed")
        tap("搜索")
        XCTAssertTrue(control("移除筛选 #设计").waitForExistence(timeout: 5))
        XCTAssertTrue(control("移除筛选 近 7 天").exists)
        tap("返回")
        XCTAssertFalse(control("移除筛选 图片").exists)
        tap("全部笔记，排序与操作")
        tap("最早创建")
        tap("全部笔记，排序与操作")
        XCTAssertTrue(control("最早创建").isSelected || control("最早创建").value as? String == "1")
        tap("默认顺序")
        tap("搜索")
        tap("那年今日")
        XCTAssertTrue(app.buttons["清除搜索条件"].waitForExistence(timeout: 5))
        tap("返回")
    }

    func testSearchAndPicture() {
        tap("搜索")
        _ = keyboard()
        capture("Search")
        app.typeText("noitem527")
        XCTAssertTrue(app.buttons["清除搜索条件"].waitForExistence(timeout: 5))
        capture("NoResults")
        tap("清除搜索条件")
        tap("图片")
        XCTAssertTrue(control("移除筛选 图片").waitForExistence(timeout: 5))
        capture("ImageSearch")
        tap("筛选")
        tap("#设计")
        capture("Filters")
        tap("查看 1 条结果")
        let picture = app.buttons.matching(NSPredicate(format: "label CONTAINS '乌鸦的侧影'")).firstMatch
        XCTAssertTrue(picture.waitForExistence(timeout: 5))
        picture.tap()
        tap("查看图片 1")
        capture("Picture")
        tap("关闭")
        tap("完成")
        tap("返回")
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 5))
    }

    func testListGesturesAndUndo() {
        pinned().press(forDuration: 0.7)
        XCTAssertTrue(app.buttons["复制"].waitForExistence(timeout: 4))
        XCTAssertFalse(app.buttons["制作副本"].exists)
        capture("Actions")
        tap("关闭")
        pinned(0.9).press(forDuration: 0.05, thenDragTo: pinned(0.2))
        XCTAssertTrue(app.buttons["归档"].waitForExistence(timeout: 4))
        capture("Swipe")
        tap("归档")
        tap("撤销")
        pinned().press(forDuration: 0.65)
        XCTAssertTrue(app.buttons["取消置顶"].waitForExistence(timeout: 5))
        tap("移至回收站")
        tap("撤销")
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS '晨跑'")).firstMatch.waitForExistence(timeout: 5))
    }

    func testTrashProtection() {
        tap("打开导航")
        capture("Navigation")
        tap("回收站")
        tap("清空回收站")
        XCTAssertTrue(app.buttons["取消"].waitForExistence(timeout: 5))
        capture("EmptyConfirmation")
        tap("取消")
        let trash = app.buttons.matching(NSPredicate(format: "label CONTAINS '旧版会议提纲'")).firstMatch
        XCTAssertTrue(trash.waitForExistence(timeout: 4))
        trash.tap()
        XCTAssertTrue(app.buttons["还原"].waitForExistence(timeout: 4))
        XCTAssertFalse(app.buttons["完成"].exists)
        XCTAssertFalse(control("格式").exists)
        XCTAssertFalse(app.textViews["笔记标题"].exists)
        capture("ReadOnly")
        tap("永久删除")
        XCTAssertTrue(app.buttons["取消"].waitForExistence(timeout: 4))
        capture("DeleteConfirmation")
        tap("取消")
        tap("返回列表")
        XCTAssertTrue(trash.waitForExistence(timeout: 4))
        trash.tap()
        tap("还原")
        XCTAssertTrue(app.staticTexts["回收站是空的"].waitForExistence(timeout: 5))
        tap("返回全部笔记")
        XCTAssertTrue(trash.waitForExistence(timeout: 5))
    }

    func testChecklistConversion() {
        let first = "Hazel" + String(Int.random(in: 10000...99999))
        tap("新建笔记")
        _ = keyboard()
        app.typeText(first)
        tap("保存")
        let row = app.buttons[first]
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        row.tap()
        XCTAssertTrue(app.buttons["返回列表"].waitForExistence(timeout: 5))
        tap("转为清单")
        let tasks = app.textViews["清单内容"]
        XCTAssertTrue(tasks.waitForExistence(timeout: 5))
        _ = keyboard()
        XCTAssertEqual(tasks.value as? String, first)
        app.typeText("\nMilk")
        waitForKeyboardLayout(control("转为正文"))
        XCTAssertEqual(tasks.value as? String, first + "\nMilk")
        tap("转为正文")
        XCTAssertTrue(tasks.waitForNonExistence(timeout: 5))
        XCTAssertTrue(control("转为清单").waitForExistence(timeout: 5))
        _ = keyboard()
        let body = app.textViews.element(boundBy: 1)
        XCTAssertTrue(body.waitForExistence(timeout: 4))
        XCTAssertTrue((body.value as? String)?.contains("Milk") == true)
        tap("完成")
        let edited = app.buttons.matching(NSPredicate(format: "label CONTAINS %@ AND label CONTAINS 'Milk'", first))
        XCTAssertTrue(edited.firstMatch.waitForExistence(timeout: 5))
    }

    func testLongChecklistAndCaret() {
        tap("新建清单")
        let keys = keyboard()
        let tasks = app.textViews["清单内容"]
        let wrapped = "带上望远镜和防雨罩，沿着江边的步道走到渡口，再去对岸的书店"
        let prefix = (1...9).map { "Task\($0)" }.joined(separator: "\n")
        app.typeText(prefix + "\n" + wrapped + "\nLastTask")
        let last = control("LastTask")
        XCTAssertTrue(last.waitForExistence(timeout: 5))
        let bar = app.buttons["收起键盘"]
        waitForKeyboardLayout(bar)
        capture("LongChecklist")
        XCTAssertEqual(tasks.value as? String, prefix + "\n" + wrapped + "\nLastTask")
        XCTAssertGreaterThanOrEqual(last.frame.minY, app.buttons["返回列表"].frame.maxY)
        XCTAssertLessThanOrEqual(last.frame.maxY, bar.frame.minY + 1)
        XCTAssertLessThanOrEqual(bar.frame.maxY, keys.frame.minY + 1)
        XCTAssertGreaterThanOrEqual(last.frame.minY - control(wrapped).frame.minY, 88)
        let remove = app.buttons.matching(identifier: "删除清单项").allElementsBoundByIndex.last
        XCTAssertNotNil(remove)
        remove?.tap()
        XCTAssertEqual(tasks.value as? String, prefix + "\n" + wrapped)
        tap("保存")
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 5))
    }

    func testRapidChecklistRows() {
        tap("新建清单")
        _ = keyboard()
        let text = "Cup\nTea\nPeaches"
        app.typeText(text)
        let tasks = app.textViews["清单内容"]
        XCTAssertTrue(tasks.waitForExistence(timeout: 5))
        XCTAssertEqual(tasks.value as? String, text)
        waitForKeyboardLayout(app.buttons["收起键盘"])
        capture("RapidChecklist")
        tap("收起键盘")
        tap("Tea")
        XCTAssertEqual(tasks.value as? String, "Cup\nPeaches")
        XCTAssertEqual(app.textViews["已完成清单"].value as? String, "Tea")
        tap("Tea")
        XCTAssertEqual(tasks.value as? String, text)
        tap("添加清单项")
        _ = keyboard()
        app.typeText("Carrots")
        XCTAssertEqual(tasks.value as? String, text + "\nCarrots")
        tap("保存")
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 5))
        for text in ["Cup", "Tea", "Peaches", "Carrots"] {
            XCTAssertTrue(control(text).exists)
        }
    }

    func testQuickChecklistAndMetadata() {
        let task = "Peaches" + String(Int.random(in: 1000...9999))
        tap("新建清单")
        _ = keyboard()
        app.typeText(task)
        let entered = app.textViews["清单内容"]
        XCTAssertTrue(entered.waitForExistence(timeout: 4))
        XCTAssertEqual(entered.value as? String, task)
        app.typeText("\n")
        app.typeText("Tea")
        XCTAssertEqual(entered.value as? String, task + "\nTea")
        waitForKeyboardLayout(app.buttons["收起键盘"])
        capture("Checklist")
        tap("标签")
        XCTAssertTrue(app.textFields["标签名称"].waitForExistence(timeout: 5))
        tap("周末计划")
        capture("LabelPicker")
        tap("完成")
        XCTAssertFalse(control("提醒").exists)
        tap("背景色")
        capture("Palette")
        tap("薄荷绿")
        capture("ChecklistReady")
        tap("保存")
        let item = control(task)
        XCTAssertTrue(item.waitForExistence(timeout: 5))
        item.tap()
        XCTAssertEqual(item.value as? String, "1")
        capture("Checked")
        app.terminate()
        app.launch()
        XCTAssertTrue(item.waitForExistence(timeout: 15))
        XCTAssertEqual(item.value as? String, "1")
        XCTAssertTrue(control("Tea").exists)
    }

    func testPullToRefresh() {
        pinned().press(forDuration: 0.05, thenDragTo: point(0.42, 0.88))
        XCTAssertTrue(app.staticTexts["已刷新"].waitForExistence(timeout: 3))
        capture("Refreshed")
    }

    func testDraftShelf() {
        let one = "Lake" + String(Int.random(in: 10000...99999))
        let two = "Island" + String(Int.random(in: 10000...99999))
        for title in [one, two] {
            tap("新建笔记")
            _ = keyboard()
            app.typeText(title)
            tap("返回列表")
            XCTAssertTrue(control("继续草稿").waitForExistence(timeout: 5))
        }
        app.terminate()
        launchWorkspace()
        tap("切换草稿")
        XCTAssertTrue(control("继续编辑 " + one).waitForExistence(timeout: 5))
        capture("DraftShelf")
        tap("放弃 " + two)
        tap("取消")
        tap("继续编辑 " + one)
        _ = keyboard()
        app.typeText("Water")
        tap("保存")
        XCTAssertTrue(app.buttons[one + "Water"].waitForExistence(timeout: 5))
        tap("切换草稿")
        tap("放弃 " + two)
        tap("放弃草稿")
        XCTAssertTrue(control("保存速记").waitForExistence(timeout: 5))
        XCTAssertFalse(control("继续草稿").exists)
        XCTAssertFalse(app.buttons[two].exists)
    }

    func testRetainedDraftAfterDiscard() {
        let first = "Orchard" + String(Int.random(in: 10000...99999))
        XCTAssertTrue(app.buttons["新建笔记"].waitForExistence(timeout: 10))
        let hadDraft = app.buttons["继续草稿"].exists
        tap("新建笔记")
        _ = keyboard()
        app.typeText(first)
        tap("返回列表")
        XCTAssertTrue(app.buttons["继续草稿"].waitForExistence(timeout: 5))
        tap("新建清单")
        _ = keyboard()
        app.typeText("Apricot")
        tap("放弃草稿")
        tap("取消")
        XCTAssertEqual(app.textViews["清单内容"].value as? String, "Apricot")
        tap("放弃草稿")
        XCTAssertTrue(app.buttons["取消"].waitForExistence(timeout: 5))
        let confirm = app.buttons.matching(identifier: "放弃草稿").allElementsBoundByIndex.last
        XCTAssertNotNil(confirm)
        confirm?.tap()
        tap("继续草稿")
        XCTAssertTrue(app.staticTexts[first].waitForExistence(timeout: 5))
        tap("保存")
        XCTAssertTrue(app.buttons[first].waitForExistence(timeout: 5))
        XCTAssertEqual(app.buttons["继续草稿"].exists, hadDraft)
    }

    func testPhotoLibrary() {
        let name = "Garden" + String(Int.random(in: 10000...99999))
        tap("从图片新建")
        capture("PhotoChoices")
        let library = app.buttons.matching(NSPredicate(format: "label IN %@", ["Photo Library", "照片图库", "照片库"])).firstMatch
        XCTAssertTrue(library.waitForExistence(timeout: 6))
        library.tap()
        let photo = app.images.matching(NSPredicate(format:
            "identifier BEGINSWITH 'PXGGridLayout' OR label BEGINSWITH 'Photo,' OR label BEGINSWITH '照片，'")).firstMatch
        XCTAssertTrue(photo.waitForExistence(timeout: 15))
        capture("PhotoSelect")
        photo.tap()
        capture("PhotoSelected")
        let confirm = app.buttons.matching(NSPredicate(format: "label IN %@", ["Add", "Done", "添加", "完成"])).firstMatch
        XCTAssertTrue(confirm.waitForExistence(timeout: 5))
        confirm.tap()
        let added = app.buttons["查看图片 1"]
        XCTAssertTrue(added.waitForExistence(timeout: 15))
        capture("PhotoAdded")
        tap("继续草稿")
        XCTAssertTrue(app.textViews["笔记标题"].waitForExistence(timeout: 5))
        app.textViews["笔记标题"].tap()
        _ = keyboard()
        app.typeText(name)
        tap("保存")
        let card = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 6))
        app.terminate()
        app.launch()
        XCTAssertTrue(card.waitForExistence(timeout: 15))
        card.tap()
        tap("查看图片 1")
        XCTAssertTrue(app.images["笔记图片"].waitForExistence(timeout: 5))
        capture("PhotoRestored")
        tap("关闭")
        tap("完成")
    }

    func testLabelManagement() {
        let name = "Harbor" + String(Int.random(in: 1000...9999))
        settings()
        tap("管理标签")
        let field = app.textFields["创建新标签"]
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        if !app.keyboards.firstMatch.exists { field.tap() }
        _ = keyboard()
        app.typeText(name)
        waitForKeyboardLayout(control("完成"))
        XCTAssertEqual(field.value as? String, name)
        capture("Labels")
        tap("完成")
        tap("返回首页")
        tap("打开导航")
        tap(name)
        XCTAssertTrue(app.staticTexts["这个标签下还没有笔记"].waitForExistence(timeout: 5))
        tap("新建笔记")
        _ = keyboard()
        app.typeText("Breakwater")
        XCTAssertTrue(app.buttons["#" + name].exists)
        tap("保存")
        XCTAssertTrue(app.buttons["Breakwater"].waitForExistence(timeout: 5))
        capture("Labeled")
        tap("返回全部笔记")
    }

    func testLandscapeTyping() {
        tap("新建笔记")
        let keys = keyboard()
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        tap("格式")
        app.typeText("Landscape")
        let bar = app.buttons["撤销输入"]
        XCTAssertTrue(bar.waitForExistence(timeout: 5))
        waitForKeyboardLayout(bar)
        capture("Landscape")
        XCTAssertTrue(keys.exists)
        XCTAssertLessThanOrEqual(bar.frame.maxY, keys.frame.minY + 1)
        let text = app.staticTexts["Landscape"].firstMatch
        XCTAssertTrue(text.waitForExistence(timeout: 4))
        XCTAssertLessThanOrEqual(text.frame.maxY, bar.frame.minY + 1)
        XCTAssertGreaterThanOrEqual(text.frame.minY, app.buttons["返回列表"].frame.maxY)
        tap("保存")
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 5))
    }

    func testLongTitleAndCaret() {
        tap("新建笔记")
        _ = keyboard()
        app.typeText((1...18).map { "Row\($0)" }.joined(separator: "\n") + "\nFinalLine")
        tap("格式")
        let line = app.staticTexts["FinalLine"].firstMatch
        XCTAssertTrue(line.waitForExistence(timeout: 4))
        capture("LongText")
        XCTAssertLessThanOrEqual(line.frame.maxY, app.buttons["撤销输入"].frame.minY + 1)
        XCTAssertGreaterThan(line.frame.minY, app.buttons["返回列表"].frame.maxY)
        tap("收起键盘")
        app.swipeDown()
        let title = app.textViews["笔记标题"]
        title.tap()
        app.typeText("Start " + String(repeating: "Title 12345 ", count: 20) + "FinalWord")
        waitForKeyboardLayout(app.buttons["收起键盘"])
        XCTAssertTrue((title.value as? String)?.hasSuffix("FinalWord") == true)
        capture("LongTitle")
        XCTAssertLessThan(title.frame.maxY, app.buttons["撤销输入"].frame.minY)
        XCTAssertGreaterThanOrEqual(title.frame.minY, app.buttons["返回列表"].frame.maxY)
        tap("保存")
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 5))
        capture("LongCard")
    }

    func testChineseCapture() {
        let title = "雨后的车站" + String(Int.random(in: 1000...9999))
        let body = "最后一班车还没来，积水里倒映着路灯。"
        tap("新建笔记")
        _ = keyboard()
        app.typeText(body)
        app.textViews["笔记标题"].tap()
        app.typeText(title)
        waitForKeyboardLayout(app.buttons["收起键盘"])
        capture("ChineseNote")
        tap("保存")
        let row = app.buttons.matching(NSPredicate(format: "label CONTAINS %@ AND label CONTAINS %@", title, body)).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 5))
    }

    func testChineseQuickEntry() {
        let first = "傍晚坐在桥边，终于读完了最后一页。"
        let last = "明天带一本新书去。"
        let field = app.textViews.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        field.tap()
        _ = keyboard()
        let send = app.buttons["保存速记"]
        waitForKeyboardLayout(send)
        app.typeText(first)
        waitForKeyboardLayout(send)
        tap("速记格式")
        tap("粗体")
        app.typeText(last)
        waitForKeyboardLayout(send)
        XCTAssertTrue((field.value as? String)?.contains(first + last) == true)
        capture("ChineseQuick")
        tap("放大编辑")
        XCTAssertTrue(app.buttons["返回列表"].waitForExistence(timeout: 5))
        _ = keyboard()
        let body = app.textViews.element(boundBy: 1)
        XCTAssertTrue((body.value as? String)?.contains(first + last) == true)
        tap("保存")
        let row = app.buttons.matching(NSPredicate(format: "label CONTAINS %@ AND label CONTAINS %@", first, last))
        XCTAssertTrue(row.firstMatch.waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["继续草稿"].exists)
    }

    func testEditorKeyboard() throws {
        XCTAssertTrue(app.buttons["新建笔记"].waitForExistence(timeout: 10))
        let headerY = app.buttons["打开导航"].frame.midY
        for label in ["打开导航", "打开筛选", "搜索", "新建笔记", "新建清单", "从图片新建"] {
            let frame = app.buttons[label].frame
            XCTAssertGreaterThanOrEqual(min(frame.width, frame.height), 44, label)
        }
        capture("Home")
        pinned().tap()
        XCTAssertTrue(app.buttons["返回列表"].waitForExistence(timeout: 5))
        capture("Detail")
        app.textViews.element(boundBy: 1).tap()
        let keys = keyboard()
        let bar = app.descendants(matching: .any)["格式"].firstMatch
        XCTAssertTrue(bar.isHittable)
        for label in ["标签", "添加图片", "转为清单", "格式", "背景色", "收起键盘"] {
            let frame = control(label).frame
            XCTAssertGreaterThanOrEqual(min(frame.width, frame.height), 44, label)
            XCTAssertLessThanOrEqual(frame.maxY, keys.frame.minY + 1, label)
        }
        capture("Keyboard")
        XCTAssertLessThanOrEqual(bar.frame.maxY, keys.frame.minY + 1)
        bar.tap()
        XCTAssertTrue(app.buttons["撤销输入"].waitForExistence(timeout: 3))
        XCTAssertTrue(keys.exists)
        XCTAssertEqual(app.buttons["返回列表"].frame.midY, headerY, accuracy: 1)
        capture("Format")
        app.buttons["完成"].tap()
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 5))
        XCTAssertEqual(app.buttons["打开导航"].frame.midY, headerY, accuracy: 1)
    }

    func testEditSwipeAndRelaunch() {
        let marker = String(Int.random(in: 1000...9999))
        pinned().tap()
        let title = app.textViews["笔记标题"]
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        title.tap()
        _ = keyboard()
        app.typeText(marker)
        app.textViews.element(boundBy: 1).tap()
        app.descendants(matching: .any)["格式"].firstMatch.tap()
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH '粗体'")).firstMatch.tap()
        app.typeText(marker)
        capture("Edited")
        let edge = app.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: 0.36))
        let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.73, dy: 0.36))
        edge.press(forDuration: 0.05, thenDragTo: end)
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 5))
        app.terminate()
        app.launch()
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 20))
        pinned().tap()
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        capture("Reloaded")
        XCTAssertTrue((title.value as? String)?.contains(marker) == true)
        XCTAssertTrue((app.textViews.element(boundBy: 1).value as? String)?.contains(marker) == true)
    }
}
