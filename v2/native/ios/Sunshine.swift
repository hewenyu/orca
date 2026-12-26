import AVFoundation
import NativeShell
import UIKit
import VisionKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication,
                     configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: nil, sessionRole: session.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        let controller = SunshineController()
        window.rootViewController = controller
        self.window = window
        window.makeKeyAndVisible()
        controller.receive(connectionOptions.urlContexts)
    }

    func sceneDidDisconnect(_ scene: UIScene) {
        (window?.rootViewController as? SunshineController)?.disconnect()
        window = nil
    }

    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        (window?.rootViewController as? SunshineController)?.receive(contexts)
    }
}

final class SunshineController: UIViewController, DataScannerViewControllerDelegate {
    private let app = NshAppView()
    private var pending: NshHostReply?
    private var permission: Task<Void, Never>?

    override func loadView() {
        view = app
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        app.limits = NshLimits(memoryMB: 256, stackKB: 2048, loadBudget: 30, callBudget: 15, maxNodes: 50000)
        app.handle("scanPairingCode") { [weak self] data, reply in
            guard let self, self.pending == nil, self.presentedViewController == nil,
                  DataScannerViewController.isSupported else {
                reply.reject("Scanner unavailable")
                return
            }
            let labels = data as? [String: Any]
            self.requestCamera(title: labels?["title"] as? String ?? "Scan code",
                               cancel: labels?["cancel"] as? String ?? "Cancel", reply: reply)
        }
        let url = Bundle.main.bundleURL.appendingPathComponent("nsh/bundle.nshc")
        do {
            try app.loadBundle(at: url)
        } catch {
            let label = UILabel()
            label.backgroundColor = .systemBackground
            label.textAlignment = .center
            label.text = "Could not load Sunshine."
            view = label
        }
    }

    func receive(_ contexts: Set<UIOpenURLContext>) {
        guard let url = contexts.first?.url, url.scheme == "sunshine" || url.scheme == "orca", url.host == "pair" else { return }
        // The NSH client validates the ticket and asks for confirmation before dialing.
        app.send("pairingLink", url.absoluteString)
    }

    private func requestCamera(title: String, cancel: String, reply: NshHostReply) {
        pending = reply
        permission = Task { [weak self] in
            let granted = await AVCaptureDevice.requestAccess(for: .video)
            guard !Task.isCancelled else { return }
            guard let self else {
                reply.reject("Scanner unavailable")
                return
            }
            self.permission = nil
            guard granted, DataScannerViewController.isAvailable,
                  self.viewIfLoaded?.window != nil, self.presentedViewController == nil else {
                self.finish(unavailable: true)
                return
            }
            let scanner = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])],
                qualityLevel: .balanced, recognizesMultipleItems: false, isHighlightingEnabled: true)
            scanner.delegate = self
            scanner.title = title
            scanner.navigationItem.leftBarButtonItem = UIBarButtonItem(
                title: cancel, style: .plain, target: self, action: #selector(self.cancelScan))
            let sheet = UINavigationController(rootViewController: scanner)
            sheet.modalPresentationStyle = .fullScreen
            self.present(sheet, animated: true) { [weak self, weak scanner] in
                guard let self, let scanner, self.pending != nil else { return }
                do { try scanner.startScanning() }
                catch { self.finish(unavailable: true) }
            }
        }
    }

    func disconnect() {
        app.removeHandler("scanPairingCode")
        permission?.cancel()
        permission = nil
        finish()
    }

    @objc private func cancelScan() {
        finish()
    }

    private func finish(_ code: String? = nil, unavailable: Bool = false) {
        guard let reply = pending else { return }
        pending = nil
        if let sheet = presentedViewController as? UINavigationController,
           let scanner = sheet.topViewController as? DataScannerViewController {
            scanner.delegate = nil
            scanner.stopScanning()
            sheet.dismiss(animated: true)
        }
        if unavailable { reply.reject("Camera unavailable") }
        else { reply.resolve(code) }
    }

    func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem],
                     allItems: [RecognizedItem]) {
        for case .barcode(let barcode) in addedItems {
            if let text = barcode.payloadStringValue, !text.isEmpty {
                finish(text)
                return
            }
        }
    }

    func dataScanner(_ dataScanner: DataScannerViewController,
                     becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
        finish(unavailable: true)
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { NshAppView.preferredStatusBarStyle }
    override var prefersStatusBarHidden: Bool { NshAppView.prefersStatusBarHidden }
    override var preferredStatusBarUpdateAnimation: UIStatusBarAnimation {
        NshAppView.preferredStatusBarUpdateAnimation
    }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        NshAppView.supportedInterfaceOrientations ?? super.supportedInterfaceOrientations
    }
}
