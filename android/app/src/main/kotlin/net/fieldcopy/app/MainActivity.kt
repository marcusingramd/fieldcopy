package net.fieldcopy.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.ActivityManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.core.content.FileProvider
import androidx.core.location.LocationManagerCompat
import androidx.core.net.toUri
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import java.io.File
import java.io.IOException
import java.time.LocalDate
import kotlin.math.ceil
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import net.fieldcopy.app.data.History
import net.fieldcopy.app.data.Checked
import net.fieldcopy.app.data.Mode
import net.fieldcopy.app.data.Settings
import net.fieldcopy.app.data.Store
import net.fieldcopy.app.data.Updates
import net.fieldcopy.app.data.backup
import net.fieldcopy.app.data.openBackup
import net.fieldcopy.app.data.writeArchive
import net.fieldcopy.app.data.LogPart
import net.fieldcopy.app.data.Opened
import net.fieldcopy.app.data.Part
import net.fieldcopy.app.decoder.Input
import net.fieldcopy.app.decoder.Inputs
import net.fieldcopy.app.decoder.Listener
import net.fieldcopy.app.decoder.Passage
import net.fieldcopy.app.decoder.Recording
import net.fieldcopy.app.decoder.Recordings
import net.fieldcopy.app.decoder.Station
import net.fieldcopy.app.decoder.Status
import net.fieldcopy.app.decoder.Talker
import net.fieldcopy.app.decoder.conversationText
import net.fieldcopy.app.learn.Lesson
import net.fieldcopy.app.learn.Study
import net.fieldcopy.app.log.Activation
import net.fieldcopy.app.log.Contact
import net.fieldcopy.app.log.Countries
import net.fieldcopy.app.log.Log
import net.fieldcopy.app.log.MODES
import net.fieldcopy.app.shack.Feeds
import net.fieldcopy.app.shack.Point
import net.fieldcopy.app.shack.Spot
import net.fieldcopy.app.text.Availability
import net.fieldcopy.app.text.Nano
import net.fieldcopy.app.text.Task
import net.fieldcopy.app.ui.AskHistory
import net.fieldcopy.app.ui.ContactSheet
import net.fieldcopy.app.ui.DataActions
import net.fieldcopy.app.ui.DecoderActions
import net.fieldcopy.app.ui.DecoderScreen
import net.fieldcopy.app.ui.Draft
import net.fieldcopy.app.ui.Frame
import net.fieldcopy.app.ui.HistoryScreen
import net.fieldcopy.app.ui.KeyerScreen
import net.fieldcopy.app.ui.LogActions
import net.fieldcopy.app.ui.LogbookScreen
import net.fieldcopy.app.ui.Page
import net.fieldcopy.app.ui.PartsDialog
import net.fieldcopy.app.ui.RecordingActions
import net.fieldcopy.app.ui.SettingsScreen
import net.fieldcopy.app.ui.Sound
import net.fieldcopy.app.ui.contactsIn
import net.fieldcopy.app.ui.heardFrom
import net.fieldcopy.app.ui.learn.Exercise
import net.fieldcopy.app.ui.learn.ExerciseScreen
import net.fieldcopy.app.ui.learn.PracticeScreen
import net.fieldcopy.app.ui.learn.Studying
import net.fieldcopy.app.ui.shack.ShackActions
import net.fieldcopy.app.ui.shack.ShackScreen
import net.fieldcopy.app.ui.shack.rememberShackData
import net.fieldcopy.app.ui.theme.FieldcopyTheme
import net.fieldcopy.app.ui.theme.isDark

class MainActivity : ComponentActivity(), DecoderActions, LogActions, RecordingActions, DataActions, ShackActions {
    private val inputs = mutableStateOf(emptyList<Input>())
    private var writing: Job? = null

    /** What is about to be saved to a file. Android may close the app while the place for it is chosen. */
    private val exported get() = File(cacheDir, "export")
    private val message = mutableStateOf<String?>(null)
    private val draft = mutableStateOf<Draft?>(null)
    private val countries by lazy { Countries.load(this) }
    private val feeds = Feeds { countries }

    // Phones don't know the type of ADIF files, and would not let one be chosen by it.
    private val chooseFile = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) lifecycleScope.launch(Dispatchers.IO) {
            val text = runCatching { contentResolver.openInputStream(uri)!!.use { it.readBytes().decodeToString() } }
            val added = text.getOrNull()?.let(Log::import)
            message.value = if (added == null) "No contacts found. Choose an ADIF file (.adi)." else listOfNotNull(
                "${contactsIn(added.added)} added.",
                if (added.known > 0) "${added.known} already in the log." else null,
                if (added.skipped > 0) "${added.skipped} left out, with no callsign or time." else null,
            ).joinToString(" ")
        }
    }
    private val chooseBackup = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) lifecycleScope.launch {
            val found = withContext(Dispatchers.IO) { openBackup { contentResolver.openInputStream(uri) ?: throw IOException() } }
            if (found == null) say("Not a valid backup file") else choosing.value = Choosing(found.parts.associateWith { part ->
                when (part) {
                    Part.Log -> contactsIn(found.restored.log!!.contacts.size)
                    Part.Texts -> count(found.restored.texts!!.size, "session")
                    Part.Recordings -> count(found.recordings, "recording")
                    else -> null
                }
            }, found)
        }
    }

    /** What the user is asked to choose from, for a backup. */
    private class Choosing(val parts: Map<Part, String?>, val from: Opened? = null)

    private val choosing = mutableStateOf<Choosing?>(null)

    private val createFile = registerForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
        if (uri != null) lifecycleScope.launch(Dispatchers.IO) {
            val saved = runCatching {
                contentResolver.openOutputStream(uri, "wt")!!.use { out -> exported.inputStream().use { it.copyTo(out) } }
            }
            exported.delete()
            withContext(Dispatchers.Main) { say(if (saved.isSuccess) "File saved" else "The file couldn't be saved") }
        }
    }

    /** The notification has a button to stop. Listening also works if it isn't allowed. */
    private val ask = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { answers ->
        if (answers[Manifest.permission.RECORD_AUDIO] == true) Listener.start(this) else Listener.denied()
    }

    @OptIn(ExperimentalMaterial3Api::class)
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Store.open(this)
        History.open(this)
        Log.open(this)
        Study.open(this)
        Recordings.open(this)
        Listener.load(Store.settings.value.mode)
        followConversation()
        lifecycleScope.launch(Dispatchers.IO) { History.load() }
        lifecycleScope.launch { Updates.checkDaily() }
        setContent {
            val settings by Store.settings.collectAsStateWithLifecycle()
            val dark = settings.theme.isDark()
            SideEffect {
                val clear = android.graphics.Color.TRANSPARENT
                val bars = if (dark) SystemBarStyle.dark(clear) else SystemBarStyle.light(clear, clear)
                enableEdgeToEdge(bars, bars)
            }
            FieldcopyTheme(settings.theme, settings.seed) {
                var main by rememberSaveable { mutableStateOf(Page.Decoder) }
                /** Opened from the main page, such as settings. */
                var over by rememberSaveable { mutableStateOf<Page?>(null) }
                val page = over ?: main
                val go = { next: Page ->
                    over = next.takeIf { it.selected == null }
                    if (over == null) main = next
                }
                var exercise by remember { mutableStateOf<Exercise?>(null) }
                // Each page is as it was left.
                val pages = rememberSaveableStateHolder()
                val progress by Study.progress.collectAsStateWithLifecycle()
                val study = Studying(progress, settings, Study::change, ::change)
                val sound = remember { Sound() }
                val nano by Nano.availability.collectAsStateWithLifecycle()
                BackHandler(page != Page.Decoder) { if (over != null) over = null else main = Page.Decoder }
                BackHandler(exercise != null) { exercise = null }
                LaunchedEffect(page) { if (page == Page.Settings || settings.nano) Nano.check() }
                val checked by Updates.checked.collectAsStateWithLifecycle()
                val listening by remember { Listener.decoding.map { it.status == Status.Listening }.distinctUntilChanged() }
                    .collectAsStateWithLifecycle(false)
                val shown = exercise
                if (shown != null) ExerciseScreen(shown, study) { exercise = it } else Frame(page, go, listening, checked is Checked.Found, main) {
                    pages.SaveableStateProvider(page) { when (page) {
                        Page.Decoder -> {
                            val decoding by Listener.decoding.collectAsStateWithLifecycle()
                            val written by Nano.written.collectAsStateWithLifecycle()
                            val able = settings.nano && nano is Availability.Ready
                            val talk by Talker.conversation.collectAsStateWithLifecycle()
                            val recorded by Recordings.seconds.collectAsStateWithLifecycle()
                            DecoderScreen(decoding, talk, settings, sound, inputs.value, able, written, recorded, this)
                        }
                        Page.Logbook -> {
                            val log by Log.log.collectAsStateWithLifecycle()
                            LogbookScreen(log, settings.log, message.value, { message.value = null }, this)
                        }
                        Page.Shack -> {
                            val log by Log.log.collectAsStateWithLifecycle()
                            val data = rememberShackData(settings.shack, feeds, File(filesDir, "shack"))
                            ShackScreen(settings.shack, data, countries, log.contacts, this)
                        }
                        Page.Keyer -> KeyerScreen(study, ::copy)
                        Page.Practice -> PracticeScreen(
                            study,
                            { track, level -> exercise = Exercise.Level(Lesson(track, level, progress)) },
                            { exercise = Exercise.Other(it) },
                            ::importBackup,
                        )
                        Page.History -> {
                            val entries by History.entries.collectAsStateWithLifecycle()
                            val recordings by Recordings.all.collectAsStateWithLifecycle()
                            HistoryScreen(entries, settings.history == true, recordings.orEmpty(), this, ::copy) { id ->
                                lifecycleScope.launch(Dispatchers.IO) { History.delete(id) }
                            }
                        }
                        Page.Settings -> SettingsScreen(
                            settings,
                            study,
                            nano,
                            BuildConfig.VERSION_NAME,
                            checked,
                            ::change,
                            onCheck = { lifecycleScope.launch { Nano.check() } },
                            onDownload = { lifecycleScope.launch { Nano.download() } },
                            onDeleteHistory = {
                                Talker.deleteKept()
                                lifecycleScope.launch(Dispatchers.IO) { History.deleteAll() }
                            },
                            onUpdates = { lifecycleScope.launch { Updates.check() } },
                            onGet = { runCatching { startActivity(Intent(Intent.ACTION_VIEW, it.url.toUri())) } },
                            data = this,
                        )
                    } }
                }
                draft.value?.let { heard ->
                    val log by Log.log.collectAsStateWithLifecycle()
                    val close = { draft.value = null }
                    ModalBottomSheet(close, sheetState = rememberModalBottomSheetState(true)) {
                        ContactSheet(heard, log, settings.log, this@MainActivity, {}, close) { contact, _ ->
                            save(contact)
                            close()
                            Toast.makeText(this@MainActivity, "${contact.call} logged", Toast.LENGTH_SHORT).show()
                        }
                    }
                }
                choosing.value?.let { asked ->
                    PartsDialog(asked.parts, asked.from != null, { choosing.value = null }) { parts ->
                        if (asked.from == null) exportBackup(parts) else importBackup(asked.from, parts)
                    }
                }
                val full by Recordings.failed.collectAsStateWithLifecycle()
                LaunchedEffect(full) { if (full) say("The recording couldn't be saved. The phone may be full.") }
                if (settings.history == null) AskHistory { keep -> change { it.copy(history = keep) } }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        inputs.value = Inputs.list(this)
    }

    /** Android refuses the model to apps that are not on the screen. */
    override fun onStop() {
        super.onStop()
        writing?.cancel()
    }

    override fun start() {
        val wanted = mutableListOf(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) wanted += Manifest.permission.POST_NOTIFICATIONS
        ask.launch(wanted.toTypedArray())
    }

    override fun stop() = Listener.stop(this)

    override fun record() {
        Listener.record()
    }

    override fun endRecording() {
        Listener.endRecording()
    }

    override fun clear() = Listener.clear()

    override fun copy(text: String) {
        getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Fieldcopy", text))
    }

    override fun picture(out: FloatArray) = Listener.picture(out)

    override fun change(patch: (Settings) -> Settings) {
        val before = Store.settings.value
        Store.change(patch)
        val now = Store.settings.value
        if (now.decoder != before.decoder) Listener.configure(now.decoder)
        if (now.input != before.input) Listener.stop(this)
        if (now.mode != before.mode) {
            Listener.stop(this)
            Listener.load(now.mode)
            followConversation()
        }
        if (now.history != before.history) Talker.keep(now.history == true)
    }

    override fun write(task: Task) {
        val decoding = Listener.decoding.value
        val talk = Talker.conversation.value
        // Who said what helps with a summary.
        val sorted = task == Task.Summarize && Store.settings.value.mode == Mode.Conversation && talk.messages.isNotEmpty()
        val text = if (sorted) conversationText(talk) else decoding.copy.text + decoding.pending.text
        writing?.cancel()
        writing = lifecycleScope.launch { Nano.write(task, text) }
    }

    private fun followConversation() {
        val settings = Store.settings.value
        if (settings.mode == Mode.Conversation) Talker.open(this, settings.history == true)
    }

    override fun log(station: Station) {
        draft.value = heardFrom(station, Talker.conversation.value, Store.settings.value.log.call)
    }

    override fun save(contact: Contact) = Log.put(contacts = listOf(contact))

    override fun delete(contact: Contact) = Log.deleteContact(contact.id)

    override fun save(activation: Activation) = Log.put(activations = listOf(activation))

    override fun delete(activation: Activation) = Log.deleteActivation(activation.id)

    override fun importLog() = chooseFile.launch(arrayOf("*/*"))

    override fun export(name: String, text: String) {
        lifecycleScope.launch {
            val ready = withContext(Dispatchers.IO) { runCatching { exported.writeText(text) }.isSuccess }
            if (ready) createFile.launch(name) else say("The file couldn't be saved")
        }
    }

    private fun say(text: String) = Toast.makeText(this, text, Toast.LENGTH_LONG).show()

    private fun count(n: Int, one: String) = if (n == 1) "1 $one" else "$n ${one}s"

    override fun exportBackup() {
        val log = Log.log.value
        // Without it, the backup would look complete.
        if (!log.ready) return
        val recordings = Recordings.all.value.orEmpty()
        val texts = History.entries.value.orEmpty()
        choosing.value = Choosing(buildMap {
            put(Part.Progress, null)
            if (log.contacts.isNotEmpty()) put(Part.Log, contactsIn(log.contacts.size))
            put(Part.Settings, null)
            if (texts.isNotEmpty()) put(Part.Texts, count(texts.size, "session"))
            val size = ceil(recordings.sumOf { it.file.length() } / 1e6).toInt()
            if (recordings.isNotEmpty()) put(Part.Recordings, "${count(recordings.size, "recording")}, $size MB")
        })
    }

    private fun exportBackup(parts: Set<Part>) {
        val log = Log.log.value
        val text = backup(
            Store.settings.value.takeIf { Part.Settings in parts },
            Study.progress.value.takeIf { Part.Progress in parts },
            LogPart(log.contacts, log.activations).takeIf { Part.Log in parts },
            History.entries.value?.takeIf { Part.Texts in parts },
        )
        val name = "fieldcopy-${LocalDate.now()}"
        if (Part.Recordings !in parts) return export("$name.json", text)
        lifecycleScope.launch {
            val ready = withContext(Dispatchers.IO) {
                runCatching { writeArchive(exported.outputStream().buffered(), text, Recordings.all.value.orEmpty()) }.isSuccess
            }
            if (ready) createFile.launch("$name.zip") else say("The backup couldn't be made. The phone may be full.")
        }
    }

    private fun importBackup(from: Opened, parts: Set<Part>) {
        val found = from.restored
        if (Part.Settings in parts) found.settings?.let(::change)
        if (Part.Progress in parts) found.progress?.let { new ->
            Study.change { before -> new.copy(experience = new.experience ?: before.experience) }
        }
        if (Part.Log in parts) found.log?.let { Log.put(it.contacts, it.activations) }
        lifecycleScope.launch {
            val done = withContext(Dispatchers.IO) {
                runCatching {
                    if (Part.Texts in parts) found.texts?.let(History::add)
                    if (Part.Recordings in parts) from.addRecordings()
                }.isSuccess
            }
            say(if (done) "Backup imported" else "Not everything could be imported. The phone may be full.")
        }
    }

    // Phones don't always know the type of these files.
    override fun importBackup() = chooseBackup.launch(arrayOf("application/json", "application/zip", "application/octet-stream", "text/*"))

    /** Android deletes all that the app has, takes back its permissions and closes it. */
    override fun deleteEverything() {
        Listener.stop(this)
        getSystemService(ActivityManager::class.java).clearApplicationUserData()
    }

    override fun licenses() = assets.open("licenses.txt").use { it.readBytes().decodeToString() }

    override fun split(recording: Recording) {
        Recordings.split(recording)
    }

    override fun correct(id: Long, passages: List<Passage>) = Recordings.correct(id, passages)

    override fun delete(recording: Recording) = Recordings.delete(recording.id)

    override fun save(recording: Recording) {
        lifecycleScope.launch {
            if (write(recording, exported)) createFile.launch(recording.name)
        }
    }

    override fun share(recording: Recording) {
        lifecycleScope.launch {
            val folder = File(cacheDir, "shared")
            withContext(Dispatchers.IO) {
                folder.deleteRecursively()
                folder.mkdirs()
            }
            val file = File(folder, recording.name)
            if (!write(recording, file)) return@launch
            val uri = FileProvider.getUriForFile(this@MainActivity, "$packageName.files", file)
            val send = Intent(Intent.ACTION_SEND).setType("audio/wav").putExtra(Intent.EXTRA_STREAM, uri)
            send.clipData = ClipData.newRawUri(null, uri)
            startActivity(Intent.createChooser(send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null))
        }
    }

    private suspend fun write(recording: Recording, to: File): Boolean {
        val done = withContext(Dispatchers.IO) {
            runCatching { to.outputStream().buffered().use { Recordings.write(recording, it) } }.isSuccess
        }
        if (!done) say("The file couldn't be saved")
        return done
    }

    override fun countryOf(call: String) = countries.of(call)

    private var located: ((Point?) -> Unit)? = null
    private val askPlace = registerForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        val done = located ?: return@registerForActivityResult
        located = null
        if (allowed) findPlace(done) else done(null)
    }

    override fun locate(done: (Point?) -> Unit) {
        located = done
        askPlace.launch(Manifest.permission.ACCESS_COARSE_LOCATION)
    }

    @SuppressLint("MissingPermission")
    private fun findPlace(done: (Point?) -> Unit) {
        val manager = getSystemService(LocationManager::class.java)
        val provider = listOf("fused", LocationManager.NETWORK_PROVIDER).firstOrNull { name ->
            name in manager.allProviders && manager.isProviderEnabled(name)
        } ?: return done(null)
        LocationManagerCompat.getCurrentLocation(manager, provider, null as CancellationSignal?, mainExecutor) { found ->
            done(found?.let { Point(it.latitude, it.longitude) })
        }
    }

    override fun log(spot: Spot) {
        val mode = spot.mode.takeIf { it in MODES }
        draft.value = Draft(call = spot.call, khz = spot.khz, mode = mode, reference = spot.reference.orEmpty())
    }

    override fun closeWritten() {
        writing?.cancel()
        Nano.close()
    }
}
