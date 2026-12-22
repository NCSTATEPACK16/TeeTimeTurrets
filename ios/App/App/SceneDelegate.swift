import UIKit
import Capacitor
import WebKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = GameBridgeViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    /// Back from the Home screen, Control Center or a system sheet: the web view may have lost focus.
    func sceneDidBecomeActive(_ scene: UIScene) {
        (window?.rootViewController as? GameBridgeViewController)?.focusWebView()
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

/// Capacitor's view controller, plus what a controller-only game needs: the web view is made first
/// responder after every page load and whenever the app comes back to the front.
///
/// WebKit on iOS hands game controllers to a web view only while it is first responder (WebKit bug
/// 269292). Capacitor makes it first responder once, in `viewDidAppear`, before the page has
/// loaded; free drive is a second page, and a trip to the Home screen can take focus away. With a
/// touch screen a tap puts it back, but this game is played with no tap at all.
class GameBridgeViewController: CAPBridgeViewController {
    private var loadingObservation: NSKeyValueObservation?

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        loadingObservation = webView?.observe(\.isLoading, options: [.new]) { [weak self] webView, _ in
            guard !webView.isLoading else { return }
            DispatchQueue.main.async { self?.focusWebView() }
        }
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        focusWebView()
    }

    func focusWebView() {
        guard let webView = webView, webView.window != nil, !webView.isFirstResponder else { return }
        webView.becomeFirstResponder()
    }
}
