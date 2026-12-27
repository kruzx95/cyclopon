import SwiftUI
import WebKit

@main
struct CycloPonRiderApp: App {
    @StateObject private var tracker = Tracker()
    var body: some Scene {
        WindowGroup { RiderHome().environmentObject(tracker) }
    }
}

struct RiderHome: View {
    @EnvironmentObject var tracker: Tracker
    @State private var tab = 0
    @State private var riderURL = URL(string: "https://cyclopon.my.id/rider")!
    private let green = Color(red: 4/255, green: 120/255, blue: 87/255)

    var body: some View {
        TabView(selection: $tab) {
            cockpit
                .tabItem { Label("Cockpit", systemImage: "speedometer") }.tag(0)
            WebPanel(url: riderURL, tracker: tracker)
                .tabItem { Label("Rider", systemImage: "person.crop.circle") }.tag(1)
            Group {
                if let rider = tracker.rider {
                    WebPanel(url: URL(string: "https://cyclopon.my.id/watch/\(rider.eventId)")!, tracker: nil)
                } else {
                    VStack(spacing: 16) {
                        Text("Login rider untuk membuka peta event.")
                        Button("Buka Rider") { tab = 1 }
                    }.padding()
                }
            }
            .tabItem { Label("Live Map", systemImage: "map") }.tag(2)
        }
        .tint(green)
    }

    private var cockpit: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    HStack {
                        Image(systemName: "bicycle").font(.title2)
                        Text("CYCLOPON").font(.headline.weight(.heavy))
                        Spacer()
                        Text(tracker.active ? "GPS aktif" : "Siaga")
                            .font(.caption.weight(.semibold)).foregroundStyle(green)
                    }
                    .foregroundStyle(green)
                    VStack(alignment: .leading, spacing: 6) {
                        Text(tracker.rider.map { "BIB #\($0.bib)" } ?? "Belum login")
                            .font(.title.bold())
                        Text(tracker.rider?.name ?? "Masuk dengan BIB dan PIN di tab Rider")
                        if let rider = tracker.rider {
                            Text(rider.eventName).font(.subheadline).foregroundStyle(.secondary)
                        }
                    }.frame(maxWidth: .infinity, alignment: .leading)
                        .padding(18).background(.background, in: RoundedRectangle(cornerRadius: 16))
                    Button {
                        if tracker.rider == nil && !tracker.active { tab = 1 }
                        else { tracker.toggle() }
                    } label: {
                        Label(tracker.active ? "Stop GPS" : "Mulai GPS",
                              systemImage: tracker.active ? "stop.fill" : "play.fill")
                            .frame(maxWidth: .infinity).padding(10).font(.headline)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(tracker.active ? .red : green)
                    LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                        metric("Terkirim", "\(tracker.sent)")
                        metric("Antre offline", "\(tracker.queued)")
                        metric("Fix terakhir", tracker.lastFix)
                        metric("Mode GPS", tracker.mode)
                        metric("Akurasi", tracker.accuracy)
                        metric("Kecepatan", tracker.speed)
                    }
                    if !tracker.error.isEmpty {
                        Text(tracker.error).font(.footnote).foregroundStyle(.red)
                    }
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Izin lokasi").font(.headline)
                        Text(tracker.authorization == .authorizedAlways ? "Selalu" :
                            tracker.authorization == .authorizedWhenInUse ? "Saat digunakan" : "Belum diizinkan")
                        Text("Biarkan GPS aktif selama perjalanan. Periksa izin lokasi di Pengaturan jika akses ditolak.")
                            .font(.footnote).foregroundStyle(.secondary)
                        Button("Buka Pengaturan") {
                            if let url = URL(string: UIApplication.openSettingsURLString) {
                                UIApplication.shared.open(url)
                            }
                        }
                    }
                }.padding(16)
            }
            .background(Color(uiColor: .secondarySystemBackground))
            .navigationTitle("Cockpit")
        }
    }

    private func metric(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            Text(value).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
        }.frame(maxWidth: .infinity, alignment: .leading)
            .padding(12).background(.background, in: RoundedRectangle(cornerRadius: 12))
    }
}

struct WebPanel: UIViewRepresentable {
    let url: URL
    var tracker: Tracker?

    func makeCoordinator() -> Coordinator { Coordinator(tracker: tracker) }
    func makeUIView(context: Context) -> WKWebView {
        let web = WKWebView()
        web.navigationDelegate = context.coordinator
        web.allowsBackForwardNavigationGestures = true
        web.load(URLRequest(url: url))
        context.coordinator.loadedURL = url
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        if tracker == nil && context.coordinator.loadedURL != url {
            context.coordinator.loadedURL = url
            web.load(URLRequest(url: url))
        }
    }

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        coordinator.timer?.invalidate()
        web.navigationDelegate = nil
        web.stopLoading()
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate {
        weak var tracker: Tracker?
        var timer: Timer?
        var loadedURL: URL?
        init(tracker: Tracker?) { self.tracker = tracker }
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            guard tracker != nil else { return }
            timer?.invalidate()
            sync(webView)
            timer = Timer.scheduledTimer(withTimeInterval: 3.5, repeats: true) { [weak self, weak webView] _ in
                Task { @MainActor in
                    if let webView { self?.sync(webView) }
                }
            }
        }
        private func sync(_ web: WKWebView) {
            guard web.url?.scheme == "https", web.url?.host == "cyclopon.my.id" else { return }
            web.evaluateJavaScript("sessionStorage.getItem('riderConfig') || localStorage.getItem('riderConfig') || ''") { [weak self] value, error in
                guard error == nil, let text = value as? String else { return }
                if text.isEmpty { self?.tracker?.updateRider(nil); return }
                guard let data = text.data(using: .utf8),
                      let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let rider = obj["rider"] as? [String: Any],
                      let event = obj["event"] as? [String: Any],
                      let id = event["id"] as? Int, id > 0 else { return }
                let bib = (rider["bib"] as? String) ?? (rider["bib"] as? NSNumber)?.stringValue ?? ""
                guard !bib.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
                self?.tracker?.updateRider(Rider(eventId: id, eventName: event["name"] as? String ?? "",
                    bib: bib, name: rider["name"] as? String ?? ""))
            }
        }
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { decisionHandler(.cancel); return }
            if url.scheme == "https" && url.host == "cyclopon.my.id" {
                decisionHandler(.allow)
            } else {
                if action.navigationType == .linkActivated &&
                    ["https", "http", "tel", "mailto", "whatsapp"].contains(url.scheme ?? "") {
                    UIApplication.shared.open(url)
                }
                decisionHandler(.cancel)
            }
        }
    }
}
