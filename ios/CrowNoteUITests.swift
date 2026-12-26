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

    func settings() {
        tap("打开导航")
        tap("设置")
        XCTAssertTrue(app.buttons["管理标签"].waitForExistence(timeout: 5))
    }

    func testNewDraftAndSave() {
        let text = "River" + String(Int.random(in: 10000...99999))
        tap("新建记事")
        XCTAssertTrue(app.buttons["返回列表"].waitForExistence(timeout: 5))
        capture("New")
        _ = keyboard()
        app.typeText(text)
        tap("返回列表")
        XCTAssertTrue(app.buttons["继续草稿"].waitForExistence(timeout: 5))
        app.terminate()
        app.launch()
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
        tap("新建记事")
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
        XCTAssertTrue(app.buttons["新建记事"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons[text].exists)
        capture("DarkHome")
        settings()
        tap("跟随系统")
        tap("返回首页")
    }

    func testFeedSortingAndFilters() {
        tap("全部笔记，排序与操作")
        capture("Sort")
        tap("最近创建")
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
        point(0.45, 0.21).press(forDuration: 0.7)
        XCTAssertTrue(app.buttons["制作副本"].waitForExistence(timeout: 4))
        capture("Actions")
        tap("关闭")
        point(0.83, 0.25).press(forDuration: 0.05, thenDragTo: point(0.23, 0.25))
        XCTAssertTrue(app.buttons["归档"].waitForExistence(timeout: 4))
        capture("Swipe")
        tap("归档")
        tap("撤销")
        point(0.47, 0.25).press(forDuration: 0.65)
        XCTAssertTrue(app.buttons["取消置顶"].waitForExistence(timeout: 5))
        tap("移至回收站")
        tap("撤销")
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 5))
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
        XCTAssertFalse(app.textViews["记事标题"].exists)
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
        tap("返回全部记事")
        XCTAssertTrue(trash.waitForExistence(timeout: 5))
    }

    func testChecklistConversion() {
        let first = "Hazel" + String(Int.random(in: 10000...99999))
        tap("新建记事")
        _ = keyboard()
        app.typeText(first)
        tap("保存")
        let row = app.buttons[first]
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        row.tap()
        tap("转为清单")
        _ = keyboard()
        let tasks = app.textViews["清单内容"]
        XCTAssertEqual(tasks.value as? String, first)
        app.typeText("\nMilk")
        XCTAssertEqual(tasks.value as? String, first + "\nMilk")
        tap("转为正文")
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
        tap("提醒")
        capture("Reminder")
        tap("明天 08:00")
        tap("颜色")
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
        point(0.42, 0.22).press(forDuration: 0.05, thenDragTo: point(0.42, 0.60))
        XCTAssertTrue(app.staticTexts["已刷新"].waitForExistence(timeout: 3))
        capture("Refreshed")
    }

    func testRetainedDraftAfterDiscard() {
        let first = "Orchard" + String(Int.random(in: 10000...99999))
        XCTAssertTrue(app.buttons["新建记事"].waitForExistence(timeout: 10))
        let hadDraft = app.buttons["继续草稿"].exists
        tap("新建记事")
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
        app.textViews["记事标题"].tap()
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
        XCTAssertTrue(app.images["记事图片"].waitForExistence(timeout: 5))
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
        XCTAssertTrue(app.staticTexts["这个标签下还没有记事"].waitForExistence(timeout: 5))
        tap("新建记事")
        _ = keyboard()
        app.typeText("Breakwater")
        XCTAssertTrue(app.buttons["#" + name].exists)
        tap("保存")
        XCTAssertTrue(app.buttons["Breakwater"].waitForExistence(timeout: 5))
        capture("Labeled")
        tap("返回全部记事")
    }

    func testLandscapeTyping() {
        tap("新建记事")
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
        tap("新建记事")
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
        let title = app.textViews["记事标题"]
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
        tap("新建记事")
        _ = keyboard()
        app.typeText(body)
        app.textViews["记事标题"].tap()
        app.typeText(title)
        waitForKeyboardLayout(app.buttons["收起键盘"])
        capture("ChineseNote")
        tap("保存")
        let row = app.buttons.matching(NSPredicate(format: "label CONTAINS %@ AND label CONTAINS %@", title, body)).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 5))
    }

    func testEditorKeyboard() throws {
        XCTAssertTrue(app.buttons["新建记事"].waitForExistence(timeout: 10))
        for label in ["打开导航", "打开筛选", "搜索", "新建记事", "新建清单", "从图片新建"] {
            let frame = app.buttons[label].frame
            XCTAssertGreaterThanOrEqual(min(frame.width, frame.height), 44, label)
        }
        capture("Home")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.43, dy: 0.24)).tap()
        XCTAssertTrue(app.buttons["返回列表"].waitForExistence(timeout: 5))
        capture("Detail")
        app.textViews.element(boundBy: 1).tap()
        let keys = keyboard()
        let bar = app.descendants(matching: .any)["格式"].firstMatch
        XCTAssertTrue(bar.isHittable)
        for label in ["标签", "添加图片", "转为清单", "格式", "提醒", "颜色", "收起键盘"] {
            let frame = control(label).frame
            XCTAssertGreaterThanOrEqual(min(frame.width, frame.height), 44, label)
            XCTAssertLessThanOrEqual(frame.maxY, keys.frame.minY + 1, label)
        }
        capture("Keyboard")
        XCTAssertLessThanOrEqual(bar.frame.maxY, keys.frame.minY + 1)
        bar.tap()
        XCTAssertTrue(app.buttons["撤销输入"].waitForExistence(timeout: 3))
        XCTAssertTrue(keys.exists)
        capture("Format")
        app.buttons["完成"].tap()
        XCTAssertTrue(app.buttons["打开导航"].waitForExistence(timeout: 5))
    }

    func testEditSwipeAndRelaunch() {
        let marker = String(Int.random(in: 1000...9999))
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.43, dy: 0.24)).tap()
        let title = app.textViews["记事标题"]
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
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.43, dy: 0.24)).tap()
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        capture("Reloaded")
        XCTAssertTrue((title.value as? String)?.contains(marker) == true)
        XCTAssertTrue((app.textViews.element(boundBy: 1).value as? String)?.contains(marker) == true)
    }
}
