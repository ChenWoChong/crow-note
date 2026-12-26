import UIKit
import WebKit

// Tauri owns UIApplication and the scene lifecycle. Keep this channel UI-only.
final class PhoneFeedback: NSObject, WKScriptMessageHandler {
    private weak var webView: WKWebView?

    func install(in view: UIView) {
        if let web = view as? WKWebView {
            guard webView !== web else { return }
            webView = web
            web.scrollView.bounces = false
            web.configuration.userContentController.add(self, name: "crowUI")
            web.evaluateJavaScript("window.dispatchEvent(new Event('crow-ui-ready'))")
            return
        }
        view.subviews.forEach(install)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.protocol == "tauri",
              let command = message.body as? String else { return }
        switch command {
        case "tap": UISelectionFeedbackGenerator().selectionChanged()
        case "impact": UIImpactFeedbackGenerator(style: .light).impactOccurred()
        case "success": UINotificationFeedbackGenerator().notificationOccurred(.success)
        case "light", "dark", "system":
            webView?.window?.overrideUserInterfaceStyle =
                command == "system" ? .unspecified : (command == "dark" ? .dark : .light)
        default: break
        }
    }
}

let feedback = PhoneFeedback()
let center = NotificationCenter.default
center.addObserver(forName: UIWindow.didBecomeKeyNotification, object: nil, queue: .main) { event in
    guard let window = event.object as? UIWindow else { return }
    DispatchQueue.main.async { feedback.install(in: window) }
}
center.addObserver(forName: UIScene.didActivateNotification, object: nil, queue: .main) { event in
    (event.object as? UIWindowScene)?.windows.forEach(feedback.install)
}
start_app()
