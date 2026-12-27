import UIKit
import WebKit

// Tauri owns UIApplication and the scene lifecycle. Keep this channel UI-only.
final class PhoneFeedback: NSObject, WKScriptMessageHandler {
    private weak var webView: WKWebView?
    private weak var launchCover: UIView?
    private var scrollObservation: NSKeyValueObservation?

    // Keep the system launch mark visible until the local page has mounted.
    private func showLaunchMark(in web: WKWebView) {
        let cover = UIView(frame: web.bounds)
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.backgroundColor = .systemBackground
        cover.isUserInteractionEnabled = false
        cover.accessibilityElementsHidden = true
        let mark = UIImageView(image: UIImage(named: "LaunchMark"))
        mark.center = CGPoint(x: cover.bounds.midX, y: cover.bounds.midY)
        mark.autoresizingMask = [.flexibleTopMargin, .flexibleBottomMargin, .flexibleLeftMargin, .flexibleRightMargin]
        cover.addSubview(mark)
        web.addSubview(cover)
        launchCover = cover
        // A failed web process must not leave the launch screen covering diagnostics.
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak cover] in cover?.removeFromSuperview() }
    }

    private func revealPage() {
        guard let cover = launchCover else { return }
        launchCover = nil
        UIView.animate(withDuration: UIAccessibility.isReduceMotionEnabled ? 0 : 0.16) {
            cover.alpha = 0
        } completion: { _ in cover.removeFromSuperview() }
    }

    func install(in view: UIView) {
        if let web = view as? WKWebView {
            guard webView == nil else { return }
            webView = web
            showLaunchMark(in: web)
            web.scrollView.bounces = false
            // WebKit pans the whole page to reveal the caret, then animates it back
            // after visualViewport has reset. Only the inner editor should scroll.
            scrollObservation = web.scrollView.observe(\.contentOffset, options: .new) { scroll, _ in
                guard scroll.zoomScale == 1, !scroll.isZooming, scroll.contentOffset.y > 0,
                      scroll.contentSize.height <= scroll.bounds.height else { return }
                scroll.contentOffset.y = 0
            }
            web.configuration.userContentController.add(self, name: "crowUI")
            web.evaluateJavaScript("window.dispatchEvent(new Event('crow-ui-ready'))")
            return
        }
        view.subviews.forEach(install)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.protocol == "tauri" else { return }
        if let action = message.body as? [String: String], let raw = action["webURL"],
           let url = URL(string: raw), let scheme = url.scheme?.lowercased(), ["http", "https"].contains(scheme),
           url.host?.isEmpty == false, url.user == nil, url.password == nil {
            UIApplication.shared.open(url)
            return
        }
        guard let command = message.body as? String else { return }
        switch command {
        case "tap": UISelectionFeedbackGenerator().selectionChanged()
        case "impact": UIImpactFeedbackGenerator(style: .light).impactOccurred()
        case "success": UINotificationFeedbackGenerator().notificationOccurred(.success)
        case "light", "dark", "system":
            webView?.window?.overrideUserInterfaceStyle =
                command == "system" ? .unspecified : (command == "dark" ? .dark : .light)
            revealPage()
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
