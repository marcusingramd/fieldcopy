package net.fieldcopy.app.data

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteException
import android.database.sqlite.SQLiteOpenHelper
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.Serializable

/** What was decoded between starting and stopping. */
@Serializable
data class Entry(
    /** When it started, in milliseconds since 1970. */
    val id: Long,
    val text: String,
)

/** The decoded text of earlier sessions. None of this may be called on the main thread. */
object History {
    private const val SAVE_AFTER = 3000L
    private val SPACES = Regex("\\s+")

    private class Database(context: Context) : SQLiteOpenHelper(context, "history.db", null, 1) {
        override fun onCreate(db: SQLiteDatabase) =
            db.execSQL("CREATE TABLE sessions (id INTEGER PRIMARY KEY, text TEXT NOT NULL)")

        override fun onUpgrade(db: SQLiteDatabase, before: Int, after: Int) {}
    }

    private lateinit var database: Database
    private val state = MutableStateFlow<List<Entry>?>(null)

    /** The latest first, or null until they are loaded. */
    val entries: StateFlow<List<Entry>?> = state.asStateFlow()

    fun open(context: Context) {
        database = Database(context.applicationContext)
    }

    @Synchronized
    fun load() {
        state.value = database.readableDatabase.rawQuery("SELECT id, text FROM sessions ORDER BY id DESC", null).use {
            buildList { while (it.moveToNext()) add(Entry(it.getLong(0), it.getString(1))) }
        }
    }

    @Synchronized
    private fun put(entry: Entry) {
        val values = ContentValues().apply {
            put("id", entry.id)
            put("text", entry.text)
        }
        database.writableDatabase.insertWithOnConflict("sessions", null, values, SQLiteDatabase.CONFLICT_REPLACE)
        state.value = state.value?.let { all -> listOf(entry) + all.filter { it.id != entry.id } }
    }

    /** Adds those that are not here yet. */
    @Synchronized
    fun add(entries: List<Entry>) {
        val known = state.value.orEmpty().mapTo(HashSet(), Entry::id)
        for (entry in entries) if (known.add(entry.id)) put(entry)
        state.update { all -> all?.sortedByDescending(Entry::id) }
    }

    @Synchronized
    fun delete(id: Long) {
        database.writableDatabase.delete("sessions", "id = ?", arrayOf(id.toString()))
        state.value = state.value?.filter { it.id != id }
    }

    @Synchronized
    fun deleteAll() {
        database.writableDatabase.delete("sessions", null, null)
        state.value = emptyList()
    }

    /** Keeps the text of a session as it grows. */
    class Session {
        private val id = System.currentTimeMillis()
        private val text = StringBuilder()
        private var pending = ""
        private var savedAt = id

        fun add(copy: String, pending: String) {
            text.append(copy)
            this.pending = pending
            val now = System.currentTimeMillis()
            if (copy.isNotBlank() && now - savedAt >= SAVE_AFTER) {
                savedAt = now
                save(text.toString())
            }
        }

        /** Also keeps what was still being worked out. */
        fun end() = save(text.toString() + pending)

        private fun save(all: String) {
            val tidy = all.replace(SPACES, " ").trim()
            // A full disk must not end the decoding.
            if (tidy.isNotEmpty()) {
                try {
                    put(Entry(id, tidy))
                } catch (_: SQLiteException) {
                }
            }
        }
    }
}
