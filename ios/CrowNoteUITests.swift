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

    func testEditorKeyboard() throws {
        capture("Home")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.43, dy: 0.24)).tap()
        XCTAssertTrue(app.buttons["返回列表"].waitForExistence(timeout: 5))
        capture("Detail")
        app.textViews.element(boundBy: 1).tap()
        let keys = keyboard()
        let bar = app.descendants(matching: .any)["格式"].firstMatch
        XCTAssertTrue(bar.isHittable)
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
