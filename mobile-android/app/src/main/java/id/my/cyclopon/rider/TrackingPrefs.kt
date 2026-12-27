package id.my.cyclopon.rider

import android.content.Context

object TrackingPrefs {
    private const val PREF_NAME = "cyclopon_tracking_prefs"

    const val DEFAULT_SERVER_URL = "https://cyclopon.my.id/api/osmand"
    const val DEFAULT_WEB_URL = "https://cyclopon.my.id/rider"

    private const val KEY_DEVICE_ID = "device_id"
    private const val KEY_EVENT_ID = "event_id"
    private const val KEY_EVENT_NAME = "event_name"
    private const val KEY_BIB = "bib"
    private const val KEY_RIDER_NAME = "rider_name"
    private const val KEY_SERVER_URL = "server_url"
    private const val KEY_IS_TRACKING = "is_tracking"
    private const val KEY_SENT_COUNT = "sent_count"
    private const val KEY_LAST_FIX_TIME = "last_fix_time"
    private const val KEY_LAST_MODE = "last_mode"
    private const val KEY_LAST_ERROR = "last_error"
    private const val KEY_LAST_ACCURACY_M = "last_accuracy_m"
    private const val KEY_LAST_SPEED_KMH = "last_speed_kmh"

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)

    fun saveRider(
        context: Context,
        eventId: Int,
        eventName: String,
        bib: String,
        riderName: String
    ) {
        val cleanBib = bib.trim()
        val deviceId = if (eventId > 0) "$eventId-$cleanBib" else cleanBib
        prefs(context).edit()
            .putInt(KEY_EVENT_ID, eventId)
            .putString(KEY_EVENT_NAME, eventName.trim())
            .putString(KEY_BIB, cleanBib)
            .putString(KEY_RIDER_NAME, riderName.trim())
            .putString(KEY_DEVICE_ID, deviceId)
            .apply()
    }

    fun clearRiderIfNotTracking(context: Context) {
        if (isTracking(context)) return
        prefs(context).edit()
            .remove(KEY_EVENT_ID)
            .remove(KEY_EVENT_NAME)
            .remove(KEY_BIB)
            .remove(KEY_RIDER_NAME)
            .remove(KEY_DEVICE_ID)
            .apply()
    }

    fun getDeviceId(context: Context): String = prefs(context).getString(KEY_DEVICE_ID, "") ?: ""
    fun getEventId(context: Context): Int = prefs(context).getInt(KEY_EVENT_ID, 0)
    fun getEventName(context: Context): String = prefs(context).getString(KEY_EVENT_NAME, "") ?: ""
    fun getBib(context: Context): String = prefs(context).getString(KEY_BIB, "") ?: ""
    fun getRiderName(context: Context): String = prefs(context).getString(KEY_RIDER_NAME, "") ?: ""
    fun getServerUrl(context: Context): String =
        prefs(context).getString(KEY_SERVER_URL, DEFAULT_SERVER_URL) ?: DEFAULT_SERVER_URL

    fun isTracking(context: Context): Boolean = prefs(context).getBoolean(KEY_IS_TRACKING, false)
    fun setTracking(context: Context, active: Boolean) {
        prefs(context).edit().putBoolean(KEY_IS_TRACKING, active).apply()
    }

    fun setLocationSnapshot(context: Context, location: org.json.JSONObject) {
        prefs(context).edit().putString("location_snapshot", location.toString()).apply()
    }

    fun clearLocationSnapshot(context: Context) {
        prefs(context).edit().remove("location_snapshot").apply()
    }

    fun getLocationSnapshot(context: Context): org.json.JSONObject? = try {
        prefs(context).getString("location_snapshot", null)?.let { org.json.JSONObject(it) }
    } catch (_: Exception) { null }

    fun resetCounters(context: Context) {
        prefs(context).edit()
            .putInt(KEY_SENT_COUNT, 0)
            .putString(KEY_LAST_FIX_TIME, "")
            .putString(KEY_LAST_MODE, "Bergerak")
            .putString(KEY_LAST_ERROR, "")
            .putFloat(KEY_LAST_ACCURACY_M, -1f)
            .putFloat(KEY_LAST_SPEED_KMH, -1f)
            .apply()
    }

    fun getSentCount(context: Context): Int = prefs(context).getInt(KEY_SENT_COUNT, 0)
    fun addSentCount(context: Context, delta: Int) {
        val next = getSentCount(context) + delta
        prefs(context).edit().putInt(KEY_SENT_COUNT, next).apply()
    }

    fun getLastFixTime(context: Context): String = prefs(context).getString(KEY_LAST_FIX_TIME, "") ?: ""
    fun setLastFixTime(context: Context, label: String) {
        prefs(context).edit().putString(KEY_LAST_FIX_TIME, label).apply()
    }

    fun getLastMode(context: Context): String = prefs(context).getString(KEY_LAST_MODE, "Siaga") ?: "Siaga"
    fun setLastMode(context: Context, mode: String) {
        prefs(context).edit().putString(KEY_LAST_MODE, mode).apply()
    }

    fun getLastError(context: Context): String = prefs(context).getString(KEY_LAST_ERROR, "") ?: ""
    fun setLastError(context: Context, err: String) {
        prefs(context).edit().putString(KEY_LAST_ERROR, err).apply()
    }

    fun getLastAccuracyM(context: Context): Float = prefs(context).getFloat(KEY_LAST_ACCURACY_M, -1f)
    fun setLastAccuracyM(context: Context, accuracyM: Float) {
        prefs(context).edit().putFloat(KEY_LAST_ACCURACY_M, accuracyM).apply()
    }

    fun getLastSpeedKmh(context: Context): Float = prefs(context).getFloat(KEY_LAST_SPEED_KMH, -1f)
    fun setLastSpeedKmh(context: Context, speedKmh: Float) {
        prefs(context).edit().putFloat(KEY_LAST_SPEED_KMH, speedKmh).apply()
    }
}
