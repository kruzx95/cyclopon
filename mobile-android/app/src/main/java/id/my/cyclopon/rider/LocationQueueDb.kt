package id.my.cyclopon.rider

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

data class QueuedLocation(
    val id: Long,
    val deviceId: String,
    val lat: Double,
    val lon: Double,
    val accuracy: Float,
    val batteryRatio: Float?,
    val timestampIso: String
)

class LocationQueueDb(context: Context) :
    SQLiteOpenHelper(context.applicationContext, DB_NAME, null, DB_VERSION) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS $TABLE_QUEUE (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                device_id TEXT NOT NULL,
                lat REAL NOT NULL,
                lon REAL NOT NULL,
                accuracy REAL NOT NULL,
                battery_ratio REAL,
                timestamp_iso TEXT NOT NULL
            )
            """.trimIndent()
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2) {
            db.beginTransaction()
            try {
                db.execSQL("ALTER TABLE $TABLE_QUEUE RENAME TO ${TABLE_QUEUE}_v1")
                onCreate(db)
                db.execSQL(
                    """
                    INSERT INTO $TABLE_QUEUE (id, device_id, lat, lon, accuracy, battery_ratio, timestamp_iso)
                    SELECT id, device_id, lat, lon, accuracy, battery_ratio, timestamp_iso
                    FROM ${TABLE_QUEUE}_v1
                    """.trimIndent()
                )
                db.execSQL("DROP TABLE ${TABLE_QUEUE}_v1")
                db.setTransactionSuccessful()
            } finally {
                db.endTransaction()
            }
        } else {
            db.execSQL("DROP TABLE IF EXISTS $TABLE_QUEUE")
            onCreate(db)
        }
    }

    fun enqueue(
        deviceId: String,
        lat: Double,
        lon: Double,
        accuracy: Float,
        batteryRatio: Float?,
        timestampIso: String
    ) {
        val db = writableDatabase
        val values = ContentValues().apply {
            put("device_id", deviceId)
            put("lat", lat)
            put("lon", lon)
            put("accuracy", accuracy.toDouble())
            if (batteryRatio != null) {
                put("battery_ratio", batteryRatio.toDouble())
            } else {
                putNull("battery_ratio")
            }
            put("timestamp_iso", timestampIso)
        }
        db.insert(TABLE_QUEUE, null, values)

        // Keep queue bounded so multi-day offline sessions never bloat disk space
        db.execSQL(
            """
            DELETE FROM $TABLE_QUEUE
            WHERE id NOT IN (
                SELECT id FROM $TABLE_QUEUE ORDER BY id DESC LIMIT $MAX_ROWS
            )
            """.trimIndent()
        )
    }

    fun peekBatch(deviceId: String, limit: Int = 50): List<QueuedLocation> {
        val items = mutableListOf<QueuedLocation>()
        val db = readableDatabase
        val cursor = db.query(
            TABLE_QUEUE,
            arrayOf("id", "device_id", "lat", "lon", "accuracy", "battery_ratio", "timestamp_iso"),
            "device_id = ?",
            arrayOf(deviceId),
            null,
            null,
            "id ASC",
            limit.toString()
        )
        cursor.use { c ->
            while (c.moveToNext()) {
                val batt = if (c.isNull(5)) null else c.getDouble(5).toFloat()
                items.add(
                    QueuedLocation(
                        id = c.getLong(0),
                        deviceId = c.getString(1),
                        lat = c.getDouble(2),
                        lon = c.getDouble(3),
                        accuracy = c.getDouble(4).toFloat(),
                        batteryRatio = batt,
                        timestampIso = c.getString(6)
                    )
                )
            }
        }
        return items
    }

    fun deleteByIds(ids: List<Long>) {
        if (ids.isEmpty()) return
        val db = writableDatabase
        val placeholders = ids.joinToString(",") { "?" }
        val args = ids.map { it.toString() }.toTypedArray()
        db.delete(TABLE_QUEUE, "id IN ($placeholders)", args)
    }

    fun count(): Int {
        val db = readableDatabase
        db.rawQuery("SELECT COUNT(*) FROM $TABLE_QUEUE", null).use { c ->
            return if (c.moveToFirst()) c.getInt(0) else 0
        }
    }

    companion object {
        private const val DB_NAME = "cyclopon_gps_queue.db"
        private const val DB_VERSION = 2
        private const val TABLE_QUEUE = "gps_queue"
        private const val MAX_ROWS = 5000
    }
}
