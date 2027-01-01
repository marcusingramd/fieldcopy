package net.fieldcopy.app

import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import java.io.File
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import kotlin.random.Random
import net.fieldcopy.app.data.Checked
import net.fieldcopy.app.data.DecoderSettings
import net.fieldcopy.app.data.Entry
import net.fieldcopy.app.data.LogSettings
import net.fieldcopy.app.data.Mode
import net.fieldcopy.app.data.Settings
import net.fieldcopy.app.data.ShackSettings
import net.fieldcopy.app.data.Theme
import net.fieldcopy.app.data.Update
import net.fieldcopy.app.decoder.Conversation
import net.fieldcopy.app.decoder.Copy
import net.fieldcopy.app.decoder.Decoding
import net.fieldcopy.app.decoder.Input
import net.fieldcopy.app.decoder.NativeTalk
import net.fieldcopy.app.decoder.Passage
import net.fieldcopy.app.decoder.Recording
import net.fieldcopy.app.decoder.Station
import net.fieldcopy.app.decoder.Status
import net.fieldcopy.app.decoder.json
import net.fieldcopy.app.learn.BestSpeed
import net.fieldcopy.app.learn.CODE_LEVELS
import net.fieldcopy.app.learn.Experience
import net.fieldcopy.app.learn.Lesson
import net.fieldcopy.app.learn.Points
import net.fieldcopy.app.learn.Progress
import net.fieldcopy.app.learn.Scores
import net.fieldcopy.app.learn.Stats
import net.fieldcopy.app.learn.Track
import net.fieldcopy.app.log.Activation
import net.fieldcopy.app.log.Contact
import net.fieldcopy.app.log.Countries
import net.fieldcopy.app.log.Logbook
import net.fieldcopy.app.log.Programme
import net.fieldcopy.app.log.bandFor
import net.fieldcopy.app.shack.Conditions
import net.fieldcopy.app.shack.Forecast
import net.fieldcopy.app.shack.Latest
import net.fieldcopy.app.shack.Point
import net.fieldcopy.app.shack.Reach
import net.fieldcopy.app.shack.SpaceWeather
import net.fieldcopy.app.shack.Spot
import net.fieldcopy.app.sound.LocalPlayer
import net.fieldcopy.app.sound.Part
import net.fieldcopy.app.sound.Player
import net.fieldcopy.app.sound.SoundSettings
import net.fieldcopy.app.sound.Tone
import net.fieldcopy.app.text.Availability
import net.fieldcopy.app.text.Task
import net.fieldcopy.app.text.Written
import net.fieldcopy.app.ui.ActivationForm
import net.fieldcopy.app.ui.AskHistory
import net.fieldcopy.app.ui.ContactSheet
import net.fieldcopy.app.ui.DataActions
import net.fieldcopy.app.ui.DecoderActions
import net.fieldcopy.app.ui.DecoderScreen
import net.fieldcopy.app.ui.Frame
import net.fieldcopy.app.ui.HistoryScreen
import net.fieldcopy.app.ui.KeyerScreen
import net.fieldcopy.app.ui.LogActions
import net.fieldcopy.app.ui.LogbookScreen
import net.fieldcopy.app.data.Part as Kept
import net.fieldcopy.app.ui.Page
import net.fieldcopy.app.ui.PartsDialog
import net.fieldcopy.app.ui.PartsList
import net.fieldcopy.app.ui.RecordingActions
import net.fieldcopy.app.ui.SettingsScreen
import net.fieldcopy.app.ui.Sound
import net.fieldcopy.app.ui.Tuning
import net.fieldcopy.app.ui.VALUES
import net.fieldcopy.app.ui.WrittenText
import net.fieldcopy.app.ui.heardFrom
import net.fieldcopy.app.ui.learn.Activity
import net.fieldcopy.app.ui.learn.Exercise
import net.fieldcopy.app.ui.learn.ExerciseScreen
import net.fieldcopy.app.ui.learn.PracticeScreen
import net.fieldcopy.app.ui.learn.Studying
import net.fieldcopy.app.ui.shack.MapPanel
import net.fieldcopy.app.ui.shack.ShackActions
import net.fieldcopy.app.ui.shack.ShackData
import net.fieldcopy.app.ui.shack.ShackScreen
import net.fieldcopy.app.ui.theme.FieldcopyTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val PHONE = "w411dp-h914dp-xxhdpi"

/** Draws each screen, into app/build/screens to look at. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], qualifiers = PHONE)
class ScreensTest {
    @get:Rule
    val rule = createComposeRule()

    private val called = mutableListOf<String>()
    private val actions = object : DecoderActions {
        override fun start() { called += "start" }
        override fun stop() { called += "stop" }
        override fun record() { called += "record" }
        override fun endRecording() { called += "end" }
        override fun clear() { called += "clear" }
        override fun copy(text: String) { called += text }
        override fun picture(out: FloatArray) = 0
        override fun change(patch: (Settings) -> Settings) { called += patch(Settings()).toString() }
        override fun write(task: Task) { called += task.name }
        override fun closeWritten() {}
        override fun log(station: Station) { called += "log ${station.call}" }
    }
    private val logging = object : LogActions {
        override fun change(patch: (Settings) -> Settings) { called += "change" }
        override fun save(contact: Contact) { called += "save ${contact.call} ${contact.band}" }
        override fun delete(contact: Contact) { called += "delete ${contact.call}" }
        override fun save(activation: Activation) { called += "save ${activation.references} ${activation.to != null}" }
        override fun delete(activation: Activation) { called += "delete" }
        override fun importLog() { called += "import" }
        override fun export(name: String, text: String) { called += name }
        override fun countryOf(call: String) = "United States"
    }

    /** What the core makes of made-up letters, so that this shows what the app would. */
    private val talk by lazy {
        val said = listOf(
            0 to "CQ CQ DE K1ABC K1ABC K",
            1 to "K1ABC DE W2XYZ W2XYZ KN",
            0 to "W2XYZ DE K1ABC GM TNX FER CALL UR RST 579 579 NAME IS BOB BOB QTH BOSTON BOSTON MA HW CPY? W2XYZ DE K1ABC KN",
            1 to "K1ABC DE W2XYZ R R FB BOB UR RST 599 599 NAME IS ANN ANN QTH ALBANY NY WX CLEAR ES COLD RIG KX3 5 W K1ABC DE W2XYZ KN",
        )
        var utc = 1_798_632_840_000.0
        val letters = said.flatMap { (who, text) ->
            text.mapIndexed { i, char ->
                val gap = if (i == 0) 2.5 else if (char == ' ' || text[i - 1] == ' ') 0.45 else 0.18
                utc += gap * 1000 + 180
                val space = char == ' '
                val sure = if (i % 37 == 20) 0.7 else 0.99
                """{"char":"$char","utc":$utc,"gap":$gap,"hz":${if (space) null else 612 + who * 24},"level":${
                    if (space) null else 22 - who * 6},"dit":${if (space) null else if (who == 0) 0.057 else 0.065},"sure":$sure}"""
            }
        }
        json.decodeFromString<Conversation>(NativeTalk.hear(NativeTalk.open(""), "[${letters.joinToString()}]")!!)
    }
    private val text = "CQ CQ DE K1ABC K1ABC K  K1ABC DE W2XYZ W2XYZ KN  W2XYZ DE K1ABC GM TNX FE R CALL UR RST 579 579 " +
        "NAME IS BOB BOB QTH BOSTPN BOSTON MA HW CPY? W2XYZ DE K1ABC KN "
    private val copy = Copy(text, text.indices.joinToString("") { if (it in 63..65) "7" else if (it == 131) "4" else "9" })
    private val listening = Decoding(Status.Listening, copy = copy, pending = Copy("R R FB BO", "999999999"), hz = 612.0, wpm = 21.0)

    /** Morse at 612 Hz above some noise. */
    private fun sound() = Sound().also { sound ->
        val key = "1110111011100010111000000011101010111000101110001110101110".repeat(4)
        var at = 0
        repeat(8) {
            sound.read({ out ->
                repeat(60) { column ->
                    val on = key[at++ / 3 % key.length] == '1'
                    out[column * VALUES] = -30f
                    for (row in 0 until VALUES - 1) {
                        val far = abs((10 + row) * 18.75f - 612)
                        val noise = -88f + 6 * sin(row * 12.9f + at * 78.2f % (2 * PI).toFloat())
                        out[column * VALUES + 1 + row] = if (on) maxOf(noise, -40f - far * far / 40) else noise
                    }
                }
                60
            }, 0xFF006C4C.toInt())
        }
    }

    private fun save(name: String) {
        rule.waitForIdle()
        val image = rule.onAllNodes(isRoot()).onLast().captureToImage().asAndroidBitmap()
        val file = File("build/screens/$name.png").apply { parentFile?.mkdirs() }
        file.outputStream().use { image.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun show(page: Page, theme: Theme = Theme.Light, listening: Boolean = false, content: @Composable () -> Unit) = rule.setContent {
        FieldcopyTheme(theme, Settings().seed) { Frame(page, { called += it.name }, listening, content = content) }
    }

    /** What slides up is a window of its own, which can't be drawn here, so this only draws what is in it. */
    private fun sheet(content: @Composable () -> Unit) = rule.setContent {
        FieldcopyTheme(Theme.Light, Settings().seed) {
            Surface(color = MaterialTheme.colorScheme.surfaceContainerLow) { Box(Modifier.padding(top = 24.dp)) { content() } }
        }
    }

    private fun study(progress: Progress = Progress(), sound: SoundSettings = SoundSettings()) = Studying(progress, Settings(sound = sound), {}, {})

    @Composable
    private fun Decoder(decoding: Decoding, written: Written? = null, sound: Sound = sound(), mode: Mode = Mode.Fast, recorded: Int? = null) =
        DecoderScreen(decoding, talk, Settings(nano = true, mode = mode), sound, listOf(Input("a", "Microphone"), Input("b", "USB")), true, written, recorded, actions)

    @Test
    fun decoder() {
        rule.mainClock.autoAdvance = false
        val sound = sound()
        show(Page.Decoder) { Decoder(listening, sound = sound) }
        rule.mainClock.advanceTimeBy(500)
        save("decoder")
        rule.onNodeWithText("Correct").performClick()
        rule.onNodeWithText("Stop").performClick()
        rule.onNodeWithContentDescription("History").performClick()
        assertEquals(listOf("Correct", "stop", "History"), called)
    }

    @Test
    fun decoderDark() {
        rule.mainClock.autoAdvance = false
        val sound = sound()
        show(Page.Decoder, Theme.Dark) { Decoder(listening, sound = sound) }
        rule.mainClock.advanceTimeBy(500)
        save("decoder-dark")
    }

    @Test
    @Config(qualifiers = "w1280dp-h800dp-land-xhdpi")
    fun decoderTablet() {
        rule.mainClock.autoAdvance = false
        val sound = sound()
        show(Page.Decoder) { Decoder(listening, sound = sound) }
        rule.mainClock.advanceTimeBy(500)
        save("decoder-tablet")
    }

    private fun conversation(name: String, theme: Theme = Theme.Light) {
        val sound = sound()
        assertEquals(listOf("K1ABC", "W2XYZ"), talk.stations.map { it.call })
        rule.mainClock.autoAdvance = false
        show(Page.Decoder, theme) { Decoder(listening, sound = sound, mode = Mode.Conversation) }
        rule.mainClock.advanceTimeBy(500)
        save(name)
    }

    @Test
    fun conversation() {
        conversation("conversation")
        rule.onNodeWithContentDescription("Log W2XYZ").performClick()
        assertEquals("log W2XYZ", called.last())
        val draft = heardFrom(talk.stations[1], talk, "K1ABC")
        assertEquals(listOf("W2XYZ", "Ann", "579", "599"), listOf(draft.call, draft.name, draft.sent, draft.received))
    }

    @Test
    fun conversationDark() = conversation("conversation-dark", Theme.Dark)

    @Test
    @Config(qualifiers = "w1280dp-h800dp-land-xhdpi")
    fun conversationTablet() = conversation("conversation-tablet")

    @Test
    fun settingsWithoutNano() {
        val nano = Availability.Unavailable("Error 606: Feature is not available.")
        show(Page.Settings) { SettingsScreen(Settings(), study(), nano, "0.2.0", Checked.Newest, {}, { called += "check" }, {}, {}, {}, {}, data) }
        save("settings-without-nano")
        rule.onNodeWithText("Check again").performClick()
        assertEquals(listOf("check"), called)
    }

    @Test
    fun conversationEmpty() {
        val sound = sound()
        show(Page.Decoder) { DecoderScreen(Decoding(Status.Ready), Conversation(), Settings(mode = Mode.Conversation), sound, emptyList(), false, null, null, actions) }
        save("conversation-empty")
    }

    private val log: Logbook
        get() {
            val now = System.currentTimeMillis().let { it - it % 86_400_000 + 53_000_000 }
            fun contact(i: Int, call: String, name: String, place: String, khz: Double, reference: String = "", on: String? = "a") =
                Contact("$i", now - i * 420_000L - (if (on == null) 86_400_000 * 3 else 0), call, khz, bandFor(khz), "CW", "599", "579", name, place, reference, "", "K1XYZ", on)
            return Logbook(
                ready = true,
                contacts = listOf(
                    contact(0, "W2XYZ", "Ann", "Albany", 14060.0),
                    contact(1, "VK7WW", "", "", 14060.0),
                    contact(2, "K4ABC", "Jim", "Atlanta", 14061.5, "US-2150"),
                    contact(3, "DL1ABC", "Hans", "Berlin", 14060.0),
                    contact(4, "G4XYZ", "", "", 7030.0, on = null),
                    contact(5, "N7ABC", "Sue", "Boise", 10116.0, on = null),
                ).sortedByDescending(Contact::time),
                activations = listOf(
                    Activation("a", Programme.Pota, listOf("US-0001"), "K1XYZ", now - 3_600_000),
                    Activation("b", Programme.Sota, listOf("W1/HA-001"), "K1XYZ/P", now - 86_400_000L * 40, now - 86_400_000L * 40 + 3_600_000),
                ),
            )
        }
    private val own = LogSettings("K1XYZ", "14.060")

    @Test
    fun logbook() {
        show(Page.Logbook) { LogbookScreen(log, own, null, {}, logging) }
        save("logbook")
        rule.onNodeWithText("Parks and summits").performClick()
        rule.onNodeWithText("W1/HA-001").performClick()
        save("logbook-places")
        rule.onNodeWithText("Export").performClick()
        rule.onNodeWithText("Finish").performClick()
        assertEquals("save [US-0001] true", called.last())
        assertTrue(called[0].startsWith("K1XYZ-P@W1-HA-001-"))
    }

    @Test
    fun logbookEmpty() {
        show(Page.Logbook) { LogbookScreen(Logbook(ready = true), LogSettings(), null, {}, logging) }
        save("logbook-empty")
        rule.onNodeWithContentDescription("New contact").assertExists()
    }

    @Test
    @Config(qualifiers = "w1280dp-h800dp-land-xhdpi")
    fun logbookTablet() {
        show(Page.Logbook) { LogbookScreen(log, own, null, {}, logging) }
        save("logbook-tablet")
        rule.onNodeWithText("Callsign").performTextInput("k9zz")
        rule.onNodeWithText("Log contact").performClick()
        assertEquals(listOf("save K9ZZ 20 m", "change"), called)
    }

    @Test
    fun contact() {
        val draft = heardFrom(talk.stations[1], talk, "K1ABC").copy(khz = 14060.0)
        sheet { ContactSheet(draft, log, own, logging, {}, {}) { c, _ -> called += c.call } }
        save("contact")
        rule.onNodeWithText("Log contact").performClick()
        assertEquals(listOf("W2XYZ"), called)
    }

    @Test
    fun activation() {
        sheet { ActivationForm(null, "K1XYZ") { called += "${it.references}" } }
        rule.onNodeWithText("Start").performClick()
        rule.onNodeWithText("Enter a reference such as US-0001").assertExists()
        rule.onNodeWithText("Park reference").performTextInput("us-0001, us-0002")
        save("activation")
        rule.onNodeWithText("Start").performClick()
        assertEquals(listOf("[US-0001, US-0002]"), called)
    }

    @Test
    fun empty() {
        val sound = sound()
        show(Page.Decoder) { Decoder(Decoding(Status.Ready), sound = sound) }
        save("decoder-empty")
        rule.onNodeWithText("Start listening").performClick()
        assertEquals(listOf("start"), called)
        rule.onNodeWithContentDescription("Decoder settings").performClick()
        rule.onNodeWithText("Noise reduction").assertExists()
    }

    @Test
    fun corrected() {
        val fixed = text.replace("FE R", "FER").replace("BOSTPN", "BOSTON").replace(Regex(" +"), " ").trim()
        val written = Written(Task.Correct, text, fixed, busy = false)
        sheet { WrittenText(written) {} }
        save("corrected")
    }

    @Test
    fun summary() {
        val summary = "K1ABC called CQ and W2XYZ answered. K1ABC is Bob in Boston, Massachusetts, and gave W2XYZ a report of 579."
        val written = Written(Task.Summarize, text, summary, busy = false)
        sheet { WrittenText(written) {} }
        save("summary")
    }

    @Test
    fun tuning() {
        val inputs = listOf(Input("a", "Microphone"), Input("b", "USB"))
        sheet { Tuning(Settings(decoder = DecoderSettings(hz = 610)), inputs, 610, {}, {}) }
        save("tuning")
    }

    private val recordings get() = listOf(
        Recording(1_798_632_840_000, 754.0, File("a.wav")),
        Recording(1_798_546_500_000, 83.0, File("b.wav"), listOf(
            Passage(0.0, 4.0, "CQ CQ DE K1ABC K1ABC K", "CQ CQ DE K1ABC K1ABC K", true),
            Passage(5.0, 9.0, "K1ABC DE W2XYZ KN", "K1ABC DE W2XYZ KN"),
            Passage(10.0, 16.0, "NAME BOB QTH BOSTPN", "NAME BOB QTH BOSTON", true),
        )),
    )
    private val keeping = object : RecordingActions {
        override fun split(recording: Recording) {}
        override fun correct(id: Long, passages: List<Passage>) { called += "${passages.count { it.checked }} checked" }
        override fun share(recording: Recording) { called += "share" }
        override fun save(recording: Recording) { called += "save" }
        override fun delete(recording: Recording) { called += "delete" }
    }
    private val data = object : DataActions {
        override fun exportBackup() { called += "export" }
        override fun importBackup() { called += "import" }
        override fun deleteEverything() { called += "delete" }
        override fun licenses() = File("../../public/licenses.txt").readText()
    }

    @Test
    fun recording() {
        rule.mainClock.autoAdvance = false
        val sound = sound()
        show(Page.Decoder) { Decoder(listening, sound = sound, recorded = 72) }
        rule.mainClock.advanceTimeBy(500)
        save("recording")
        rule.onNodeWithContentDescription("Stop recording").performClick()
        assertEquals(listOf("end"), called)
    }

    @Test
    fun recordings() {
        show(Page.History) { HistoryScreen(emptyList(), true, recordings, keeping, {}, {}) }
        rule.onNodeWithText("Recordings").performClick()
        save("recordings")
        rule.onAllNodesWithText("Correct text").onLast().performClick()
        save("corrections")
        rule.onNodeWithContentDescription("Correct 0:05").performClick()
        assertEquals(listOf("3 checked"), called)
    }

    @Test
    fun licenses() {
        show(Page.Settings) { SettingsScreen(Settings(), study(), Availability.Unknown, "0.3.0", Checked.Newest, {}, {}, {}, {}, {}, {}, data) }
        rule.onNodeWithText("Export backup").performScrollTo()
        save("settings-data")
        rule.onNodeWithText("Licenses").performScrollTo()
        save("settings-end")
        rule.onNodeWithText("Licenses").performClick()
        rule.waitUntil(5000) { rule.onAllNodesWithText("MIT License").fetchSemanticsNodes().isNotEmpty() }
        save("licenses")
    }

    @Test
    fun parts() {
        val parts = mapOf(Kept.Progress to null, Kept.Log to "42 contacts", Kept.Settings to null, Kept.Texts to "7 sessions", Kept.Recordings to "3 recordings, 12 MB")
        var chosen: Set<Kept>? = null
        rule.setContent { FieldcopyTheme(Theme.Light, Settings().seed) { PartsDialog(parts, true, {}) { chosen = it } } }
        rule.onNodeWithText("Recordings").performClick()
        rule.onNodeWithText("Import").performClick()
        assertEquals(parts.keys - Kept.Recordings, chosen)
    }

    @Test
    fun partsList() {
        sheet { Box(Modifier.padding(24.dp)) { PartsList(mapOf(Kept.Progress to null, Kept.Log to "42 contacts", Kept.Recordings to "3 recordings, 12 MB"), setOf(Kept.Progress, Kept.Log), true) {} } }
        save("import")
    }

    @Test
    fun history() {
        val entries = listOf(Entry(1_798_632_840_000, text.trim()), Entry(1_798_546_500_000, "CQ POTA DE K4XYZ K4XYZ K"))
        show(Page.History) { HistoryScreen(entries, true, recordings, keeping, {}, {}) }
        save("history")
    }

    @Test
    fun settings() {
        val found = Checked.Found(Update("0.4.0", "https://example.com/a.apk"))
        show(Page.Settings) { SettingsScreen(Settings(nano = true, history = true), study(), Availability.Ready("nano-v3"), "0.2.0", found, {}, {}, {}, {}, {}, { called += it.url }, data) }
        save("settings")
        rule.onNodeWithText("Download").performScrollTo().performClick()
        assertEquals(listOf("https://example.com/a.apk"), called)
        save("settings-update")
        assertEquals(1, rule.onAllNodesWithText("Model: nano-v3").fetchSemanticsNodes().size)
    }

    /** Titles stay on one line on a small phone and with large text. */
    @Test
    fun titleFits() {
        rule.mainClock.autoAdvance = false
        var scale by mutableStateOf(1f)
        rule.setContent {
            val density = LocalDensity.current
            CompositionLocalProvider(LocalDensity provides Density(density.density, scale)) {
                FieldcopyTheme(Theme.Light, Settings().seed) {
                    Frame(Page.Decoder, {}) { Decoder(listening, mode = Mode.Conversation) }
                }
            }
        }
        for (x in listOf(1f, 1.15f, 1.3f, 1.5f, 2f)) {
            scale = x
            rule.mainClock.advanceTimeBy(500)
            val names = Page.entries.map { it.label } + listOf("Stop", "Record", "Clear")
            for (node in names.flatMap { rule.onAllNodesWithText(it, useUnmergedTree = true).fetchSemanticsNodes() }) {
                val found = mutableListOf<TextLayoutResult>()
                node.config[SemanticsActions.GetTextLayoutResult].action!!(found)
                assertEquals("${node.config[SemanticsProperties.Text]} at $x", 1, found.single().lineCount)
                // Rounding can take up to a pixel.
                assertTrue("${node.config[SemanticsProperties.Text]} at $x: ${found.single().getLineRight(0)} of ${node.size.width}", found.single().getLineRight(0) <= node.size.width + 1)
            }
            save("decoder-text-$x")
        }
    }

    @Test
    fun goesBackToTheDecoder() {
        show(Page.Logbook, listening = true) { LogbookScreen(Logbook(ready = true), LogSettings(), null, {}, logging) }
        save("listening-elsewhere")
        rule.onNodeWithContentDescription("Back to the decoder, which is listening", useUnmergedTree = true).performClick()
        assertEquals(listOf("Decoder"), called)
    }

    @Test
    fun asks() {
        show(Page.Decoder) {
            Decoder(Decoding(Status.Ready))
            AskHistory { called += "$it" }
        }
        rule.onNodeWithText("Keep").performClick()
        assertEquals(listOf("true"), called)
    }

    /** Someone part of the way through. */
    private val learned = Progress(
        experience = Experience.New,
        chars = "ETAIMNSU".associate { "$it" to Stats(20, if (it == 'U') 14 else 19, if (it == 'U') "1101101101" else "1111111111") },
        codes = CODE_LEVELS[0].items.associate { it.id to Stats(4, 4, "1111") },
        scores = Scores(simple = mapOf(0 to 1.0, 1 to 0.95, 2 to 0.7), codes = mapOf(0 to 1.0)),
        points = Points(falling = 214, words = 96),
        speed = BestSpeed(14, 8),
    )
    private val silence = object : Player {
        override fun play(text: String, settings: SoundSettings, onEnd: () -> Unit) { called += "play $text" }
        override fun playTogether(parts: List<Part>, settings: SoundSettings, onEnd: () -> Unit) {
            called += "play ${parts.joinToString(" + ") { it.text }}"
            onEnd()
        }
        override fun stop() {}
        override fun signal(code: String, dit: Double, after: Double, settings: SoundSettings): () -> Unit = {}
        override fun tone(settings: SoundSettings) = object : Tone {
            override fun down(on: Boolean) {}
            override fun pulse(seconds: Double) {}
            override fun close() {}
        }
    }

    /** Practice as it is in the app, with answers kept. */
    private fun practice(first: Progress, exercise: Exercise? = null, theme: Theme = Theme.Light, sound: SoundSettings = SoundSettings()) = rule.setContent {
        FieldcopyTheme(theme, Settings().seed) {
            var progress by remember { mutableStateOf(first) }
            var settings by remember { mutableStateOf(Settings(log = LogSettings("K1XYZ"), sound = sound)) }
            var open by remember { mutableStateOf(exercise) }
            val study = Studying(progress, settings, { progress = it(progress) }, { settings = it(settings) })
            CompositionLocalProvider(LocalPlayer provides silence) {
                val shown = open
                if (shown != null) ExerciseScreen(shown, study) { open = it }
                else Frame(Page.Practice, { called += it.name }) {
                    PracticeScreen(study, { track, level -> open = Exercise.Level(Lesson(track, level, progress)) }, { open = Exercise.Other(it) }, {})
                }
            }
        }
    }

    private fun keyer() {
        show(Page.Keyer) { CompositionLocalProvider(LocalPlayer provides silence) { KeyerScreen(study()) {} } }
    }

    @Test
    fun keyerKey() {
        keyer()
        save("keyer-key")
    }

    @Test
    fun keyerTyped() {
        keyer()
        rule.onNodeWithText("Keyboard").performClick()
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false
        rule.onNodeWithContentDescription("Text to send").performTextInput("CQ CQ DE K1XYZ K1XYZ BT NAME BOB SK")
        rule.mainClock.advanceTimeBy(2500)
        save("keyer-typed")
    }

    @Test
    fun practice() {
        practice(Progress())
        save("practice-welcome")
        rule.onNodeWithText("I know the alphabet").performClick()
        save("practice-activities")
        rule.onNodeWithText("Reference").performClick()
        save("practice-reference")
        rule.onNodeWithText("How Morse code works").performClick()
        save("practice-how")
        rule.onNodeWithContentDescription("Settings").performClick()
        assertEquals("Settings", called.last())
    }

    @Test
    fun learn() {
        practice(learned)
        save("learn")
        rule.onNodeWithText("How to learn Morse code").performClick()
        save("learn-how")
        rule.onNodeWithText("Prosigns").performClick()
        save("learn-prosigns")
    }

    @Test
    fun learnDark() {
        practice(learned, theme = Theme.Dark)
        save("learn-dark")
    }

    @Test
    fun lesson() {
        val lesson = Lesson(Track.Simple, 2, learned, Random(1))
        practice(learned, Exercise.Level(lesson))
        save("lesson-new")
        while (lesson.step!!.teach) {
            rule.onNodeWithText("Next").performClick()
            rule.waitForIdle()
        }
        assertEquals("play ${lesson.step!!.id}", called.last())
        save("lesson")
        rule.onNodeWithText(if (lesson.step!!.id == "E") "T" else "E").performClick()
        save("lesson-wrong")
        rule.onNodeWithText("Continue").performClick()
        repeat(lesson.total) {
            rule.waitForIdle()
            rule.onNodeWithText(lesson.step!!.id).performClick()
            rule.mainClock.advanceTimeBy(800)
        }
        save("lesson-result")
        rule.onNodeWithText("Next level").performClick()
        rule.onNodeWithText("D").assertExists()
    }

    @Test
    fun prosigns() {
        val lesson = Lesson(Track.Codes, 0, learned, Random(1))
        practice(learned, Exercise.Level(lesson))
        save("prosigns")
        rule.onNodeWithText(lesson.step!!.answer).performClick()
        assertTrue(lesson.correct)
    }

    @Test
    fun wordCopy() {
        practice(learned.copy(experience = Experience.Alphabet), Exercise.Other(Activity.Words))
        save("copy-start")
        rule.onNodeWithText("Start").performClick()
        rule.waitForIdle()
        val word = called.last().removePrefix("play ")
        rule.onNodeWithText("Q").performClick()
        save("copy")
        rule.onNodeWithText("Enter").performClick()
        save("copy-wrong")
        rule.onNodeWithText("Continue").performClick()
        rule.waitForIdle()
        assertTrue(called.last() != "play $word")
    }

    @Test
    fun speed() {
        practice(learned.copy(experience = Experience.Alphabet), Exercise.Other(Activity.Speed))
        save("speed-start")
        rule.onNodeWithText("Start").performClick()
        rule.waitForIdle()
        called.last().removePrefix("play ").forEach { rule.onNodeWithText("$it").performClick() }
        rule.onNodeWithText("Enter").performClick()
        save("speed")
        rule.mainClock.advanceTimeBy(1000)
        rule.onNodeWithText("13 WPM").assertExists()
        repeat(19) {
            rule.waitForIdle()
            rule.onNodeWithText("Skip").performClick()
            rule.onNodeWithText("Continue").performClick()
        }
        save("speed-result")
    }

    private fun falling(name: String, sound: SoundSettings, theme: Theme = Theme.Light) {
        rule.mainClock.autoAdvance = false
        practice(learned.copy(experience = Experience.Alphabet), Exercise.Other(Activity.Falling), theme, sound)
        rule.mainClock.advanceTimeBy(100)
        rule.onNodeWithText("Start").performClick()
        rule.mainClock.advanceTimeBy(8500)
        save(name)
    }

    @Test
    fun falling() {
        falling("falling", SoundSettings())
        rule.onNodeWithText(called.last().removePrefix("play ")).performClick()
        rule.mainClock.advanceTimeBy(100)
        save("falling-caught")
        rule.onNodeWithContentDescription("Pause").performClick()
        rule.mainClock.advanceTimeBy(100)
        rule.onNodeWithText("Resume").assertExists()
    }

    @Test
    fun fallingSilent() = falling("falling-silent", SoundSettings(silent = true), Theme.Dark)

    @Test
    @Config(qualifiers = "w1280dp-h800dp-land-xhdpi")
    fun learnTablet() {
        practice(learned)
        save("learn-tablet")
        rule.onNodeWithText("Reference").performClick()
        save("reference-tablet")
    }

    @Test
    fun keying() {
        practice(learned.copy(experience = Experience.Alphabet), Exercise.Other(Activity.Keying))
        save("keying-start")
        rule.onNodeWithText("Start").performClick()
        rule.waitForIdle()
        save("keying")
        // A dit alone is E, which is hardly ever asked for.
        rule.onNodeWithText("Key").performClick()
        rule.mainClock.advanceTimeBy(900)
        save("keying-mistake")
    }

    @Test
    fun keyingFree() {
        practice(learned, Exercise.Other(Activity.Keying))
        rule.onNodeWithText("Paddles").performClick()
        rule.onNodeWithText("Free").performClick()
        rule.onNodeWithText("Start").performClick()
        for (code in listOf("-.-.", "--.-", "-...-", "......-")) {
            for (symbol in code) {
                rule.onNodeWithText(if (symbol == '-') "Dah" else "Dit").performClick()
                rule.mainClock.advanceTimeBy(if (symbol == '-') 620 else 320)
            }
            rule.mainClock.advanceTimeBy(200)
        }
        save("keying-free")
    }

    @Test
    fun contacts() {
        practice(learned.copy(experience = Experience.Alphabet), Exercise.Other(Activity.Contacts))
        save("contacts-start")
        rule.onNodeWithText("Keyboard").performClick()
        rule.onNodeWithText("Start").performClick()
        rule.mainClock.advanceTimeBy(400)
        rule.waitForIdle()
        val call = called.last().substringAfter("DE ").substringBefore(' ')
        rule.onNodeWithText("Type what to send").performTextInput("$call de k1xyz k")
        rule.onNodeWithText("Send").performClick()
        rule.waitForIdle()
        assertEquals("play $call DE K1XYZ K", called.last())
        rule.onNodeWithText("Callsign").performTextInput(call)
        rule.onNodeWithText("Name").performTextInput("tom")
        save("contacts")
        rule.onNodeWithText("Check log").performClick()
        save("contacts-over")
    }

    @Test
    fun pileup() {
        practice(learned.copy(experience = Experience.Alphabet), Exercise.Other(Activity.Contacts))
        rule.onNodeWithText("Pile-up").performClick()
        rule.onNodeWithText("Start").performClick()
        rule.mainClock.advanceTimeBy(400)
        save("pileup")
    }

    @Test
    @Config(qualifiers = "w1280dp-h800dp-land-xhdpi")
    fun contactsTablet() {
        practice(learned.copy(experience = Experience.Alphabet), Exercise.Other(Activity.Contacts))
        rule.onNodeWithText("Start").performClick()
        rule.mainClock.advanceTimeBy(400)
        save("contacts-tablet")
    }

    private fun shack(theme: Theme = Theme.Light) {
        val now = System.currentTimeMillis()
        fun spot(call: String, khz: Double, where: String, lat: Double, lon: Double, minutes: Int, park: String? = null) =
            Spot(call, now - minutes * 60_000, call, khz, "CW", where, park, lat, lon)
        val spots = listOf(
            spot("G4XYZ", 14023.0, "England", 52.8, -1.6, 1),
            spot("JA1ZZZ", 21021.5, "Japan", 36.4, 138.4, 2),
            spot("VK7ZZ", 14031.0, "Australia", -23.7, 132.3, 4),
            spot("PY2ZZZ", 28012.0, "Brazil", -10.0, -53.0, 5),
            spot("ZS6ZZ", 18071.0, "South Africa", -29.1, 22.6, 9),
            spot("K9ZZ", 7031.0, "Starved Rock State Park", 41.32, -88.99, 12, "US-1022"),
            spot("OH2ZZ", 10106.0, "Finland", 63.8, 27.1, 15),
            spot("EA8ZZ", 24893.0, "Canary Islands", 28.3, -15.8, 21),
        )
        val weather = SpaceWeather(142, 96, 5.3, 12, "C2.4", 431, 0, 1)
        val data = ShackData(Latest(spots, now), Latest(weather, now), null)
        val actions = object : ShackActions {
            override fun change(patch: (Settings) -> Settings) { called += "change" }
            override fun locate(done: (Point?) -> Unit) {}
            override fun log(spot: Spot) { called += "log ${spot.call}" }
        }
        val contacts = listOf(Contact("1", 0, "K9ZZ", band = "40 m"), Contact("2", 0, "JA1ZZZ", band = "20 m"))
        val countries = Countries.load(ApplicationProvider.getApplicationContext())
        show(Page.Shack, theme) { ShackScreen(ShackSettings("FM18"), data, countries, contacts, actions) }
        drawn()
    }

    /** The map and the forecast are worked out in the background. */
    private fun drawn() = repeat(12) {
        Thread.sleep(150)
        rule.waitForIdle()
    }

    @Test
    fun shackPhone() {
        shack()
        save("shack")
        rule.onNodeWithText("G4XYZ").performClick()
        drawn()
        save("shack-spot")
        rule.onNodeWithText("Log contact").performScrollTo().performClick()
        assertEquals(listOf("log G4XYZ"), called)
        rule.onNodeWithText("Forecast").performClick()
        drawn()
        save("shack-forecast")
        rule.onNodeWithText("Space weather").performClick()
        save("shack-weather")
    }

    @Test
    fun shackFull() {
        val from = Point(38.5, -77.0)
        val to = Point(51.5, -0.1)
        rule.setContent {
            var reach by remember { mutableStateOf<Reach?>(null) }
            val context = LocalContext.current
            LaunchedEffect(Unit) { Forecast.reach(context, Conditions(12, 60, -8.0, 24.0), from, "40 m", 22) { reach = it } }
            FieldcopyTheme(Theme.Dark, Settings().seed) {
                Surface {
                    MapPanel(1_798_754_400_000, from, to, from, reach, emptyList(), { false }, "40 m", true, {}, {}, {}, {}) {
                        Text("London: 3,660 mi at 051°")
                    }
                }
            }
        }
        drawn()
        save("shack-full")
    }

    @Test
    fun shackDark() {
        shack(Theme.Dark)
        rule.onNodeWithContentDescription("Zoom in").performClick()
        rule.onNodeWithContentDescription("Zoom in").performClick()
        drawn()
        save("shack-dark")
    }

    @Test
    @Config(qualifiers = "w1280dp-h800dp-land-xhdpi")
    fun shackTablet() {
        shack()
        rule.onNodeWithText("JA1ZZZ").performClick()
        drawn()
        save("shack-tablet")
    }
}
