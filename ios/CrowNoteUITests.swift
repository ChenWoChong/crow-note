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
        XCTAssertTrue(entry.waitForExistence(timeout: 30))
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

    var entry: XCUIElement {
        app.buttons.matching(NSPredicate(format: "label IN %@", ["写笔记", "继续写"])).firstMatch
    }

    func checkTarget(_ button: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(button.exists || button.waitForExistence(timeout: 5), file: file, line: line)
        XCTAssertGreaterThanOrEqual(min(button.frame.height, button.frame.width), 44, button.label, file: file, line: line)
        XCTAssertTrue(button.isHittable, button.label, file: file, line: line)
    }

    // XCTest briefly hides the software keyboard while injecting text.
    // Measure the viewport only once both UIKit and the WebView see it again.
    func waitForTypingLayout() {
        let keys = app.keyboards.firstMatch
        let dismiss = control("收起键盘")
        let visible = NSPredicate { _, _ in
            keys.exists && keys.frame.height > 100 && dismiss.exists && dismiss.isHittable
        }
        wait(for: [expectation(for: visible, evaluatedWith: dismiss)], timeout: 8)
    }

    func testCardsAndReading() {
        checkTarget(entry)
        XCTAssertLessThanOrEqual(entry.frame.maxY, app.frame.maxY - (app.frame.height > 800 ? 34 : 0))
        XCTAssertEqual(app.textViews.count, 0)
        for name in ["打开导航", "搜索", "筛选", "更多操作", "列表视图", "外接键盘", "编辑笔记"] {
            XCTAssertFalse(app.buttons[name].exists)
        }
        capture("Cards")
        let expand = control("展开")
        checkTarget(expand)
        expand.tap()
        XCTAssertTrue(control("收起").waitForExistence(timeout: 5))
        capture("ExpandedCard")
        tap("收起")
        pinned().tap()
        XCTAssertTrue(app.buttons["返回笔记"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.keyboards.firstMatch.exists)
        XCTAssertTrue(app.textViews.firstMatch.waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["完成"].exists)
        capture("Reading")
        tap("返回笔记")
        XCTAssertTrue(entry.waitForExistence(timeout: 5))
    }

    func testInlinePictures() {
        let note = control("乌鸦的侧影")
        for _ in 0..<9 {
            if note.exists && note.isHittable { break }
            app.swipeUp()
        }
        tap("乌鸦的侧影")
        let picture = control("预览图片 浅色图标")
        XCTAssertTrue(picture.waitForExistence(timeout: 8))
        XCTAssertGreaterThan(picture.frame.height, 100)
        capture("InlinePictures")
        picture.tap()
        tap("下一张")
        XCTAssertTrue(control("上一张").isEnabled)
        XCTAssertFalse(control("下一张").isEnabled)
        tap("关闭")
        XCTAssertFalse(app.keyboards.firstMatch.exists)
        tap("返回笔记")
        XCTAssertTrue(entry.waitForExistence(timeout: 5))
    }

    func testBottomOfFeed() {
        let last = app.buttons.matching(NSPredicate(format: "label CONTAINS '手冲记录'")).firstMatch
        XCTAssertTrue(last.waitForExistence(timeout: 5))
        for _ in 0..<6 {
            if last.isHittable && last.frame.minY < entry.frame.minY - 150 { break }
            app.swipeUp(velocity: .fast)
        }
        app.swipeUp()
        checkTarget(last)
        checkTarget(entry)
        let before = last.frame.minY
        capture("EndOfFeed")
        last.tap()
        tap("返回笔记")
        XCTAssertTrue(entry.waitForExistence(timeout: 5))
        XCTAssertEqual(last.frame.minY, before, accuracy: 3)
        entry.tap()
        let keys = keyboard()
        XCTAssertFalse(app.buttons["保存"].isEnabled)
        tap("返回笔记")
        XCTAssertTrue(entry.waitForExistence(timeout: 5))
        XCTAssertTrue(keys.waitForNonExistence(timeout: 5))
        XCTAssertEqual(last.frame.minY, before, accuracy: 3)
        checkTarget(last)
    }

    func testChineseWriteAndReopen() {
        let body = "最后一班车还没来，积水里倒映着路灯。"
        tap("写笔记")
        let keys = keyboard()
        XCTAssertFalse(app.textViews["笔记标题"].exists)
        app.typeText(body)
        waitForTypingLayout()
        let send = control("保存")
        for button in [send, control("收起键盘"), control("返回笔记")] {
            checkTarget(button)
            XCTAssertLessThan(button.frame.maxY, keys.frame.minY)
        }
        capture("Writing")
        tap("收起键盘")
        XCTAssertTrue(keys.waitForNonExistence(timeout: 5))
        XCTAssertTrue((app.textViews.firstMatch.value as? String)?.contains(body) == true)
        send.tap()
        let card = app.buttons[body]
        XCTAssertTrue(card.waitForExistence(timeout: 6))
        XCTAssertTrue(card.isHittable)
        XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label == %@", body)).count, 1)
        capture("Saved")
        app.terminate()
        launchWorkspace()
        XCTAssertTrue(card.waitForExistence(timeout: 8))
        card.tap()
        XCTAssertTrue(app.textViews.firstMatch.waitForExistence(timeout: 5))
        XCTAssertTrue((app.textViews.firstMatch.value as? String)?.contains(body) == true)
        XCTAssertFalse(app.keyboards.firstMatch.exists)
        tap("返回笔记")
    }

    func testDraftSurvivesRestart() {
        let text = "傍晚去江边走了走"
        tap("写笔记")
        _ = keyboard()
        app.typeText(text)
        tap("返回笔记")
        XCTAssertTrue(app.buttons["继续写"].waitForExistence(timeout: 6))
        XCTAssertFalse(app.buttons[text].exists)
        capture("Draft")
        app.terminate()
        launchWorkspace()
        tap("继续写")
        _ = keyboard()
        XCTAssertTrue((app.textViews.firstMatch.value as? String)?.contains(text) == true)
        app.typeText("。")
        tap("保存")
        XCTAssertTrue(app.buttons[text + "。"].waitForExistence(timeout: 6))
        XCTAssertTrue(app.buttons["写笔记"].exists)
    }

    func testEditSwipeAndRelaunch() {
        let marker = "落日" + String(Int.random(in: 1000...9999))
        pinned().tap()
        let body = app.textViews.firstMatch
        XCTAssertTrue(body.waitForExistence(timeout: 5))
        body.tap()
        _ = keyboard()
        app.typeText(marker)
        capture("Editing")
        point(0.02, 0.35).press(forDuration: 0.05, thenDragTo: point(0.73, 0.35))
        XCTAssertTrue(entry.waitForExistence(timeout: 7))
        app.terminate()
        launchWorkspace()
        pinned().tap()
        XCTAssertTrue(body.waitForExistence(timeout: 5))
        XCTAssertTrue((body.value as? String)?.contains(marker) == true)
        tap("返回笔记")
    }

    func testFirstTouchAfterColdLaunch() {
        for attempt in 0..<3 {
            if attempt > 0 {
                app.terminate()
                launchWorkspace()
            }
            XCTAssertTrue(entry.isEnabled)
            entry.tap()
            let keys = keyboard()
            XCTAssertTrue(app.textViews.firstMatch.exists)
            tap("返回笔记")
            XCTAssertTrue(entry.waitForExistence(timeout: 5))
            XCTAssertTrue(keys.waitForNonExistence(timeout: 5))
        }
    }

    func testLandscapeWriting() {
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        tap("写笔记")
        let keys = keyboard()
        app.typeText("沿着山路继续走")
        waitForTypingLayout()
        let line = app.staticTexts["沿着山路继续走"].firstMatch
        XCTAssertTrue(line.waitForExistence(timeout: 5))
        XCTAssertGreaterThanOrEqual(line.frame.minY, app.buttons["返回笔记"].frame.maxY - 1)
        XCTAssertLessThanOrEqual(line.frame.maxY, keys.frame.minY + 1)
        checkTarget(control("保存"))
        capture("LandscapeWriting")
        tap("保存")
        XCTAssertTrue(entry.waitForExistence(timeout: 5))
    }

    func testLongTextAndCaret() {
        tap("写笔记")
        let keys = keyboard()
        app.typeText((1...18).map { "Row\($0)" }.joined(separator: "\n") + "\nFinalLine")
        waitForTypingLayout()
        let line = app.staticTexts["FinalLine"].firstMatch
        XCTAssertTrue(line.waitForExistence(timeout: 5))
        capture("LongWriting")
        XCTAssertLessThanOrEqual(line.frame.maxY, keys.frame.minY + 1)
        XCTAssertGreaterThan(line.frame.minY, app.buttons["返回笔记"].frame.maxY)
        tap("保存")
        XCTAssertTrue(entry.waitForExistence(timeout: 6))
        XCTAssertTrue(control("展开").waitForExistence(timeout: 5))
        tap("展开")
        XCTAssertTrue(line.waitForExistence(timeout: 5))
        capture("LongCard")
    }
}
