package id.my.cyclopon.rider

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.os.BatteryManager
import android.os.Build
import android.os.IBinder
import android.os.Looper
import android.os.Handler
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class TrackingService : Service() {

    private lateinit var fusedClient: FusedLocationProviderClient
    private lateinit var queueDb: LocationQueueDb
    private val uploadExecutor = Executors.newSingleThreadExecutor()
    private val isUploading = AtomicBoolean(false)
    private val flushRequested = AtomicBoolean(false)
    private var currentLocationCts: CancellationTokenSource? = null

    private var activeIntervalMs: Long = INTERVAL_MOVING_MS
    private var lastAnchorLocation: Location? = null
    private var consecutiveIdleFixes = 0
    private var sosBoost = false
    private var firstFixPending = false
    private var sessionStartedAtMs = 0L
    private var lastHandledFixKey: String? = null
    private val endSosBoost = Runnable {
        sosBoost = false
        if (TrackingPrefs.isTracking(applicationContext)) requestLocationUpdates(INTERVAL_MOVING_MS)
    }
    @Volatile private var lastUploadAtMs = 0L
    @Volatile private var lastAttemptAtMs = 0L
    @Volatile private var uploadFailed = false
    private val uploadHandler = Handler(Looper.getMainLooper())
    private val uploadTick = object : Runnable {
        override fun run() {
            if (!TrackingPrefs.isTracking(applicationContext)) return
            maybeFlush()
            uploadHandler.postDelayed(this, UPLOAD_CHECK_MS)
        }
    }

    private val isoFormat = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
        timeZone = TimeZone.getTimeZone("UTC")
    }
    private val wibClockFormat = SimpleDateFormat("HH:mm:ss", Locale("id", "ID")).apply {
        timeZone = TimeZone.getTimeZone("Asia/Jakarta")
    }

    private val locationCallback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            handleLocations(result.locations)
        }
    }

    private fun handleLocations(locations: List<Location>) {
        if (locations.isEmpty()) return
        var acceptedAny = false
        for (loc in locations) {
            if (enqueueLocation(loc)) acceptedAny = true
        }
        if (!acceptedAny) return

        if (firstFixPending) {
            firstFixPending = false
            triggerFlush()
        } else {
            maybeFlush()
        }
        refreshNotificationAndBroadcast()
    }

    private fun enqueueLocation(loc: Location): Boolean {
        val deviceId = TrackingPrefs.getDeviceId(applicationContext)
        if (deviceId.isBlank()) return false
        if (loc.accuracy > MAX_ACCEPTABLE_ACCURACY_M) return false

        val fixKey = "${loc.time}:${loc.latitude}:${loc.longitude}"
        if (fixKey == lastHandledFixKey) return false
        lastHandledFixKey = fixKey

        val timestampIso = isoFormat.format(Date(if (loc.time > 0) loc.time else System.currentTimeMillis()))
        val batteryRatio = readBatteryRatio()
        val speedMps = if (loc.hasSpeed() && loc.speed >= 0f) loc.speed else 0f

        queueDb.enqueue(
            deviceId = deviceId,
            lat = loc.latitude,
            lon = loc.longitude,
            accuracy = loc.accuracy,
            speedMps = speedMps,
            batteryRatio = batteryRatio,
            timestampIso = timestampIso
        )

        TrackingPrefs.setLastFixTime(applicationContext, wibClockFormat.format(Date()) + " WIB")
        TrackingPrefs.setLastAccuracyM(applicationContext, loc.accuracy)
        TrackingPrefs.setLastSpeedKmh(applicationContext, speedMps * 3.6f)
        TrackingPrefs.setLocationSnapshot(applicationContext, JSONObject()
            .put("lat", loc.latitude).put("lng", loc.longitude)
            .put("accuracy", loc.accuracy).put("speed", if (loc.hasSpeed()) maxOf(0f, loc.speed) else 0f)
            .put("time", if (loc.time > 0) loc.time else System.currentTimeMillis()))
        updateAdaptiveInterval(loc)
        return true
    }

    @SuppressLint("MissingPermission")
    private fun requestFreshFix() {
        if (!hasLocationPermission()) return
        try {
            currentLocationCts?.cancel()
            val cts = CancellationTokenSource()
            currentLocationCts = cts
            fusedClient.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, cts.token)
                .addOnSuccessListener { loc ->
                    if (loc == null) return@addOnSuccessListener
                    if (loc.time > 0 && sessionStartedAtMs > 0 && loc.time < sessionStartedAtMs - 30_000L) {
                        return@addOnSuccessListener
                    }
                    handleLocations(listOf(loc))
                }
        } catch (_: Exception) {
        }
    }

    override fun onCreate() {
        super.onCreate()
        fusedClient = LocationServices.getFusedLocationProviderClient(this)
        queueDb = LocationQueueDb(this)
        ensureNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopTrackingCleanly()
                return START_NOT_STICKY
            }
            ACTION_FLUSH -> {
                triggerFlush()
                return START_STICKY
            }
            ACTION_SOS_MODE -> {
                if (!TrackingPrefs.isTracking(applicationContext)) return START_NOT_STICKY
                sosBoost = intent.getBooleanExtra("active", false)
                uploadHandler.removeCallbacks(endSosBoost)
                if (sosBoost) uploadHandler.postDelayed(endSosBoost, 15 * 60_000L)
                requestLocationUpdates(if (sosBoost) INTERVAL_SOS_MS else INTERVAL_MOVING_MS)
                if (sosBoost && queueDb.count() > 0) triggerFlush()
                return START_STICKY
            }
            else -> {
                val deviceId = TrackingPrefs.getDeviceId(applicationContext)
                if (deviceId.isBlank()) {
                    stopTrackingCleanly()
                    return START_NOT_STICKY
                }
                if (!hasLocationPermission()) {
                    TrackingPrefs.setLastError(applicationContext, "Izin lokasi belum diberikan.")
                    stopTrackingCleanly()
                    return START_NOT_STICKY
                }

                startForegroundWithNotification()
                TrackingPrefs.clearLocationSnapshot(applicationContext)
                TrackingPrefs.setTracking(applicationContext, true)
                TrackingPrefs.setLastMode(applicationContext, "Bergerak (10d)")
                sosBoost = false
                uploadHandler.removeCallbacks(endSosBoost)
                lastAnchorLocation = null
                consecutiveIdleFixes = 0
                lastUploadAtMs = 0L
                lastAttemptAtMs = 0L
                uploadFailed = false
                flushRequested.set(false)
                firstFixPending = true
                sessionStartedAtMs = System.currentTimeMillis()
                lastHandledFixKey = null
                requestLocationUpdates(INTERVAL_MOVING_MS)
                if (queueDb.count() > 0) triggerFlush()
                uploadHandler.removeCallbacks(uploadTick)
                uploadHandler.postDelayed(uploadTick, UPLOAD_CHECK_MS)
                requestFreshFix()
                refreshNotificationAndBroadcast()
                return START_STICKY
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        uploadHandler.removeCallbacks(uploadTick)
        uploadHandler.removeCallbacks(endSosBoost)
        currentLocationCts?.cancel()
        currentLocationCts = null
        try {
            fusedClient.removeLocationUpdates(locationCallback)
        } catch (_: Exception) {
        }
        uploadExecutor.shutdownNow()
        super.onDestroy()
    }

    private fun startForegroundWithNotification() {
        val notification = buildNotification()
        val fgsType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
        } else {
            0
        }
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, fgsType)
    }

    @SuppressLint("MissingPermission")
    private fun requestLocationUpdates(intervalMs: Long) {
        if (!hasLocationPermission()) return
        try {
            fusedClient.removeLocationUpdates(locationCallback)
        } catch (_: Exception) {
        }

        val isIdle = intervalMs == INTERVAL_IDLE_MS
        val isSos = intervalMs == INTERVAL_SOS_MS
        val request = LocationRequest.Builder(
            if (isIdle) Priority.PRIORITY_BALANCED_POWER_ACCURACY else Priority.PRIORITY_HIGH_ACCURACY,
            intervalMs
        )
            .setMinUpdateIntervalMillis(if (isIdle) 25_000L else 5_000L)
            .setMinUpdateDistanceMeters(if (isSos) 5f else if (isIdle) 25f else 12f)
            .setMaxUpdateDelayMillis(if (isSos) 0L else if (isIdle) 60_000L else 5_000L)
            .build()

        activeIntervalMs = intervalMs
        fusedClient.requestLocationUpdates(request, locationCallback, Looper.getMainLooper())
    }

    private fun updateAdaptiveInterval(current: Location) {
        if (sosBoost) return
        val prev = lastAnchorLocation
        val movedM = if (prev != null) prev.distanceTo(current) else Float.MAX_VALUE
        val movingNow = movedM >= IDLE_MOVE_THRESHOLD_M || (current.hasSpeed() && current.speed >= 1.2f)

        if (movingNow) {
            lastAnchorLocation = current
            consecutiveIdleFixes = 0
            TrackingPrefs.setLastMode(applicationContext, "Bergerak (10d)")
            if (activeIntervalMs != INTERVAL_MOVING_MS) {
                requestLocationUpdates(INTERVAL_MOVING_MS)
            }
        } else {
            consecutiveIdleFixes++
            if (consecutiveIdleFixes >= 3) {
                TrackingPrefs.setLastMode(applicationContext, "Hemat (45d)")
                if (activeIntervalMs != INTERVAL_IDLE_MS) {
                    requestLocationUpdates(INTERVAL_IDLE_MS)
                }
            }
        }
    }

    private fun triggerFlush() {
        if (!isUploading.compareAndSet(false, true)) {
            flushRequested.set(true)
            return
        }
        lastAttemptAtMs = System.currentTimeMillis()
        uploadExecutor.execute {
            val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
            val wl = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "CycloPon::UploadLock")
            try {
                wl?.acquire(12_000L)
                flushQueueToServer()
            } finally {
                if (wl?.isHeld == true) {
                    try {
                        wl.release()
                    } catch (_: Exception) {
                    }
                }
                isUploading.set(false)
                if (flushRequested.getAndSet(false) && TrackingPrefs.isTracking(applicationContext)) {
                    triggerFlush()
                }
                refreshNotificationAndBroadcast()
            }
        }
    }

    private fun maybeFlush() {
        val queued = queueDb.count()
        if (queued == 0) return
        val now = System.currentTimeMillis()
        val window = if (sosBoost) MIN_UPLOAD_GAP_MS else if (activeIntervalMs == INTERVAL_IDLE_MS) UPLOAD_IDLE_MS else UPLOAD_MOVING_MS
        if (uploadFailed && now - lastAttemptAtMs < 60_000L) return
        if (now - lastAttemptAtMs < MIN_UPLOAD_GAP_MS && queued < 50) return
        if (lastUploadAtMs == 0L || now - lastUploadAtMs >= window || queued >= 50) triggerFlush()
    }

    private fun flushQueueToServer() {
        val deviceId = TrackingPrefs.getDeviceId(applicationContext)
        if (deviceId.isBlank()) return
        val serverUrl = TrackingPrefs.getServerUrl(applicationContext)

        while (true) {
            val batch = queueDb.peekBatch(deviceId, 50)
            if (batch.isEmpty()) break

            val locationsArr = JSONArray()
            for (item in batch) {
                val coords = JSONObject()
                    .put("latitude", item.lat)
                    .put("longitude", item.lon)
                    .put("accuracy", item.accuracy.toDouble())
                    .put("speed", item.speedMps.toDouble())

                val locObj = JSONObject()
                    .put("timestamp", item.timestampIso)
                    .put("coords", coords)

                if (item.batteryRatio != null) {
                    locObj.put("battery", JSONObject().put("level", item.batteryRatio.toDouble()))
                }
                locationsArr.put(locObj)
            }

            val payload = JSONObject()
                .put("device_id", deviceId)
                .put("locations", locationsArr)
                .toString()

            val ok = postJson(serverUrl, payload)
            uploadFailed = !ok
            if (ok) {
                queueDb.deleteByIds(batch.map { it.id })
                TrackingPrefs.addSentCount(applicationContext, batch.size)
                TrackingPrefs.setLastError(applicationContext, "")
                lastUploadAtMs = System.currentTimeMillis()
                if (batch.size < 50) break
            } else {
                break
            }
        }
    }

    private fun postJson(urlStr: String, body: String): Boolean {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 10_000
                readTimeout = 10_000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                setRequestProperty("Accept", "text/plain, application/json")
            }
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(body)
                writer.flush()
            }
            val code = conn.responseCode
            if (code in 200..299) {
                true
            } else {
                TrackingPrefs.setLastError(applicationContext, "Server HTTP $code")
                false
            }
        } catch (e: Exception) {
            TrackingPrefs.setLastError(applicationContext, "Offline / antre lokal")
            false
        } finally {
            conn?.disconnect()
        }
    }

    private fun stopTrackingCleanly() {
        uploadHandler.removeCallbacks(uploadTick)
        uploadHandler.removeCallbacks(endSosBoost)
        currentLocationCts?.cancel()
        currentLocationCts = null
        flushRequested.set(false)
        sosBoost = false
        TrackingPrefs.setTracking(applicationContext, false)
        TrackingPrefs.setLastMode(applicationContext, "Siaga")
        try {
            fusedClient.removeLocationUpdates(locationCallback)
        } catch (_: Exception) {
        }
        sendBroadcast(Intent(ACTION_STATUS_CHANGED).setPackage(packageName))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
    }

    private fun readBatteryRatio(): Float? {
        return try {
            val bm = getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
            val pct = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
            if (pct in 0..100) pct / 100f else null
        } catch (_: Exception) {
            null
        }
    }

    private fun hasLocationPermission(): Boolean {
        val fine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
        val coarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION)
        return fine == PackageManager.PERMISSION_GRANTED || coarse == PackageManager.PERMISSION_GRANTED
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java) ?: return
            val channel = NotificationChannel(
                CHANNEL_ID,
                "CycloPon Live GPS",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Notifikasi pelacakan GPS latar belakang saat event aktif"
                setShowBadge(false)
            }
            manager.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(): Notification {
        val bib = TrackingPrefs.getBib(applicationContext)
        val eventName = TrackingPrefs.getEventName(applicationContext)
        val sent = TrackingPrefs.getSentCount(applicationContext)
        val queued = queueDb.count()
        val mode = TrackingPrefs.getLastMode(applicationContext)

        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, TrackingService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val title = if (bib.isNotBlank()) {
            "CycloPon GPS Aktif · BIB #$bib"
        } else {
            "CycloPon GPS Aktif"
        }
        val text = buildString {
            if (eventName.isNotBlank()) append("$eventName · ")
            append("Terkirim: $sent")
            if (queued > 0) append(" · Antre: $queued")
            append(" · $mode")
        }

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(openPending)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .addAction(0, "Stop GPS", stopPending)
            .build()
    }

    private fun refreshNotificationAndBroadcast() {
        val manager = getSystemService(NotificationManager::class.java)
        if (TrackingPrefs.isTracking(applicationContext)) {
            manager?.notify(NOTIFICATION_ID, buildNotification())
        }
        sendBroadcast(Intent(ACTION_STATUS_CHANGED).setPackage(packageName))
    }

    companion object {
        const val CHANNEL_ID = "cyclopon_gps_channel"
        const val NOTIFICATION_ID = 2027
        const val ACTION_START = "id.my.cyclopon.rider.ACTION_START"
        const val ACTION_STOP = "id.my.cyclopon.rider.ACTION_STOP"
        const val ACTION_FLUSH = "id.my.cyclopon.rider.ACTION_FLUSH"
        const val ACTION_SOS_MODE = "id.my.cyclopon.rider.ACTION_SOS_MODE"
        const val ACTION_STATUS_CHANGED = "id.my.cyclopon.rider.ACTION_STATUS_CHANGED"

        private const val INTERVAL_MOVING_MS = 10_000L
        private const val INTERVAL_SOS_MS = 5_000L
        private const val INTERVAL_IDLE_MS = 45_000L
        private const val UPLOAD_MOVING_MS = 25_000L
        private const val UPLOAD_IDLE_MS = 60_000L
        private const val UPLOAD_CHECK_MS = 10_000L
        private const val MIN_UPLOAD_GAP_MS = 8_000L
        private const val IDLE_MOVE_THRESHOLD_M = 18f
        private const val MAX_ACCEPTABLE_ACCURACY_M = 50f

        fun start(context: Context) {
            val intent = Intent(context, TrackingService::class.java).apply {
                action = ACTION_START
            }
            ContextCompat.startForegroundService(context, intent)
        }

        fun stop(context: Context) {
            val intent = Intent(context, TrackingService::class.java).apply {
                action = ACTION_STOP
            }
            context.startService(intent)
        }
    }
}
