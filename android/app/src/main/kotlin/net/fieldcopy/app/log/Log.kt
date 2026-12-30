package net.fieldcopy.app.log

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteException
import android.database.sqlite.SQLiteOpenHelper
import java.util.UUID
import java.util.concurrent.Executors
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import net.fieldcopy.app.decoder.json

data class Logbook(
    /** False until it has been read from storage. */
    val ready: Boolean = false,
    /** Whether the last change couldn't be saved. */
    val failed: Boolean = false,
    /** Latest first. */
    val contacts: List<Contact> = emptyList(),
    /** Latest first. */
    val activations: List<Activation> = emptyList(),
)

/** What an import did. */
data class Added(val added: Int, val known: Int, val skipped: Int)

fun newId() = UUID.randomUUID().toString()

/** The log. A change is shown at once and saved after, in order, on a thread of its own. */
object Log {
    private const val CONTACTS = "contacts"
    private const val ACTIVATIONS = "activations"

    private class Database(context: Context) : SQLiteOpenHelper(context, "log.db", null, 1) {
        override fun onCreate(db: SQLiteDatabase) {
            for (table in listOf(CONTACTS, ACTIVATIONS)) {
                db.execSQL("CREATE TABLE $table (id TEXT PRIMARY KEY, value TEXT NOT NULL)")
            }
        }

        override fun onUpgrade(db: SQLiteDatabase, before: Int, after: Int) {}
    }

    private val worker = Executors.newSingleThreadExecutor { Thread(it, "log") }
    private var database: Database? = null
    private val state = MutableStateFlow(Logbook())
    val log: StateFlow<Logbook> = state.asStateFlow()

    fun open(context: Context) {
        if (database != null) return
        val opened = Database(context.applicationContext).also { database = it }
        worker.execute {
            try {
                val contacts = opened.values(CONTACTS) { json.decodeFromString<Contact>(it) }
                val activations = opened.values(ACTIVATIONS) { json.decodeFromString<Activation>(it) }
                state.update { it.copy(ready = true) }
                show(contacts, activations)
            } catch (_: SQLiteException) {
                state.update { it.copy(ready = true, failed = true) }
            }
        }
    }

    private fun <T : Any> Database.values(table: String, read: (String) -> T) =
        readableDatabase.rawQuery("SELECT value FROM $table", null).use {
            buildList { while (it.moveToNext()) runCatching { read(it.getString(0)) }.getOrNull()?.let(::add) }
        }

    private fun show(contacts: List<Contact>, activations: List<Activation>) = state.update { log ->
        val ids = contacts.mapTo(HashSet(), Contact::id)
        val places = activations.mapTo(HashSet(), Activation::id)
        log.copy(
            contacts = (contacts + log.contacts.filter { it.id !in ids }).sortedByDescending(Contact::time),
            activations = (activations + log.activations.filter { it.id !in places }).sortedByDescending(Activation::from),
        )
    }

    private fun save(change: (SQLiteDatabase) -> Unit) = worker.execute {
        val failed = try {
            val db = database!!.writableDatabase
            db.beginTransaction()
            try {
                change(db)
                db.setTransactionSuccessful()
            } finally {
                db.endTransaction()
            }
            false
        } catch (_: SQLiteException) {
            true
        }
        state.update { it.copy(failed = failed) }
    }

    private fun SQLiteDatabase.put(table: String, id: String, value: String) {
        val values = ContentValues().apply {
            put("id", id)
            put("value", value)
        }
        insertWithOnConflict(table, null, values, SQLiteDatabase.CONFLICT_REPLACE)
    }

    private fun SQLiteDatabase.remove(table: String, id: String) = delete(table, "id = ?", arrayOf(id))

    fun put(contacts: List<Contact> = emptyList(), activations: List<Activation> = emptyList()) {
        show(contacts, activations)
        save { db ->
            for (c in contacts) db.put(CONTACTS, c.id, json.encodeToString(c))
            for (a in activations) db.put(ACTIVATIONS, a.id, json.encodeToString(a))
        }
    }

    fun deleteContact(id: String) {
        state.update { log -> log.copy(contacts = log.contacts.filter { it.id != id }) }
        save { it.remove(CONTACTS, id) }
    }

    /** Its contacts stay in the log. */
    fun deleteActivation(id: String) {
        put(state.value.contacts.filter { it.activation == id }.map { it.copy(activation = null) })
        state.update { log -> log.copy(activations = log.activations.filter { it.id != id }) }
        save { it.remove(ACTIVATIONS, id) }
    }

    /** Adds the contacts of an ADIF file that are not in the log yet, or returns null if it has none. */
    fun import(source: String): Added? {
        val read = fromAdif(source, ::newId)
        if (read.contacts.isEmpty()) return null
        val (contacts, activations) = missing(read, state.value)
        put(contacts, activations)
        return Added(contacts.size, read.contacts.size - contacts.size, read.skipped)
    }
}

/** What an imported file has that the log doesn't. */
internal fun missing(read: Imported, log: Logbook): Pair<List<Contact>, List<Activation>> {
    // The same station, band and mode in the same minute.
    fun same(c: Contact) = listOf(c.call, c.band, c.mode, c.time.floorDiv(60_000L)).joinToString(" ")
    val known = log.contacts.mapTo(HashSet(), ::same)
    val fresh = read.contacts.filter { known.add(same(it)) }
    // The same place, callsign and day.
    fun about(a: Activation) = listOf(a.programme, a.station, a.references, dayOf(a.from))
    val existing = read.activations.mapNotNull { a ->
        log.activations.firstOrNull { about(it) == about(a) }?.let { a.id to it.id }
    }.toMap()
    val added = read.activations.filter { a -> a.id !in existing && fresh.any { it.activation == a.id } }
    return fresh.map { it.copy(activation = existing[it.activation] ?: it.activation) } to added
}
