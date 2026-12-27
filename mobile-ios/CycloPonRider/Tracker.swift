import Foundation
import SwiftUI
import CoreLocation
import Network
import UIKit

struct Rider: Codable, Equatable {
    var eventId: Int
    var eventName: String
    var bib: String
    var name: String
    var deviceId: String { "\(eventId)-\(bib)" }
}

struct Point: Codable {
    let deviceId: String
    let latitude: Double
    let longitude: Double
    let accuracy: Double
    let speed: Double
    let timestamp: String
}

@MainActor
final class Tracker: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published var rider: Rider?
    @Published var active = false
    @Published var queued = 0
    @Published var sent = 0
    @Published var lastFix = "Belum ada"
    @Published var accuracy = "Belum ada"
    @Published var speed = "Belum ada"
    @Published var mode = "Siaga"
    @Published var error = ""
    @Published var authorization: CLAuthorizationStatus = .notDetermined
    private let manager = CLLocationManager()
    private let network = NWPathMonitor()
    private var points: [Point] = []
    private var uploading = false
    private var lastUpload = Date.distantPast
    private var anchor: CLLocation?
    private var idleFixes = 0
    private let queueFile = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("CycloPon/queue.json")
    private let iso = ISO8601DateFormatter()

    override init() {
        super.init()
        manager.delegate = self
        authorization = manager.authorizationStatus
        if let data = try? Data(contentsOf: queueFile),
           let saved = try? JSONDecoder().decode([Point].self, from: data) {
            points = saved
        }
        queued = points.count
        network.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied else { return }
            Task { @MainActor in await self?.flush() }
        }
        network.start(queue: DispatchQueue(label: "CycloPon.network"))
    }

    func updateRider(_ value: Rider?) {
        if !active { rider = value }
    }

    func toggle() {
        if active { stop(); return }
        guard rider != nil else { error = "Login rider terlebih dahulu."; return }
        switch manager.authorizationStatus {
        case .notDetermined:
            manager.requestWhenInUseAuthorization()
        case .authorizedAlways, .authorizedWhenInUse:
            start()
        default:
            error = "Izinkan akses lokasi di Pengaturan iPhone."
        }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        authorization = manager.authorizationStatus
        if authorization == .denied || authorization == .restricted {
            if active { stop() }
            error = "Akses lokasi ditolak. Periksa Pengaturan."
        }
    }

    private func start() {
        guard rider != nil else { return }
        active = true
        sent = 0
        error = ""
        idleFixes = 0
        anchor = nil
        lastUpload = .distantPast
        manager.allowsBackgroundLocationUpdates = true
        manager.pausesLocationUpdatesAutomatically = false
        manager.activityType = .fitness
        setMoving(true)
        manager.startUpdatingLocation()
        Task { await flush() }
    }

    private func stop() {
        active = false
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
        mode = "Siaga"
        Task { await flush() }
    }

    private func setMoving(_ moving: Bool) {
        mode = moving ? "Bergerak" : "Hemat"
        manager.desiredAccuracy = moving ? kCLLocationAccuracyBest : kCLLocationAccuracyHundredMeters
        manager.distanceFilter = moving ? 12 : 25
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard active, let rider else { return }
        for location in locations {
            guard location.horizontalAccuracy >= 0, location.horizontalAccuracy <= 150,
                  location.timestamp > Date().addingTimeInterval(-120) else { continue }
            let velocity = max(0, location.speed)
            points.append(Point(deviceId: rider.deviceId, latitude: location.coordinate.latitude,
                longitude: location.coordinate.longitude, accuracy: location.horizontalAccuracy,
                speed: velocity, timestamp: iso.string(from: location.timestamp)))
            let moving = anchor == nil || (anchor?.distance(from: location) ?? 0) >= 18 || velocity >= 1.2
            if moving {
                anchor = location
                idleFixes = 0
                if mode != "Bergerak" { setMoving(true) }
            } else {
                idleFixes += 1
                if idleFixes >= 3 && mode != "Hemat" { setMoving(false) }
            }
            lastFix = location.timestamp.formatted(date: .omitted, time: .standard)
            accuracy = String(format: "%.0f m", location.horizontalAccuracy)
            speed = String(format: "%.1f km/j", velocity * 3.6)
        }
        if points.count > 5000 && !uploading { points.removeFirst(points.count - 5000) }
        persist()
        let window: TimeInterval = mode == "Hemat" ? 60 : 25
        if Date().timeIntervalSince(lastUpload) >= window || points.count >= 50 {
            Task { await flush() }
        }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        if (error as? CLError)?.code != .locationUnknown { self.error = error.localizedDescription }
    }

    private func persist() {
        queued = points.count
        do {
            try FileManager.default.createDirectory(at: queueFile.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(points).write(to: queueFile, options: .atomic)
        } catch { self.error = "Gagal menyimpan antrean: \(error.localizedDescription)" }
    }

    private func flush() async {
        guard !uploading else { return }
        uploading = true
        defer {
            uploading = false
            if points.count > 5000 {
                points.removeFirst(points.count - 5000)
                persist()
            }
        }
        while let first = points.first {
            let batch = Array(points.prefix(50).prefix { $0.deviceId == first.deviceId })
            let locations: [[String: Any]] = batch.map {
                ["timestamp": $0.timestamp, "coords": ["latitude": $0.latitude,
                 "longitude": $0.longitude, "accuracy": $0.accuracy, "speed": $0.speed]]
            }
            var request = URLRequest(url: URL(string: "https://cyclopon.my.id/api/osmand")!)
            request.httpMethod = "POST"
            request.timeoutInterval = 15
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            do {
                request.httpBody = try JSONSerialization.data(withJSONObject: ["device_id": first.deviceId, "locations": locations])
                let (_, response) = try await URLSession.shared.data(for: request)
                guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                    error = "Server menolak pengiriman. Antrean disimpan."
                    return
                }
                points.removeFirst(batch.count)
                sent += batch.count
                lastUpload = Date()
                error = ""
                persist()
            } catch {
                self.error = "Offline atau gagal mengirim. Antrean disimpan."
                return
            }
        }
    }
}
