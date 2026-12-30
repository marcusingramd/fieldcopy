package net.fieldcopy.app

import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import java.io.File
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import net.fieldcopy.app.data.DecoderSettings
import net.fieldcopy.app.data.Entry
import net.fieldcopy.app.data.Settings
import net.fieldcopy.app.data.Theme
import net.fieldcopy.app.decoder.Copy
import net.fieldcopy.app.decoder.Decoding
import net.fieldcopy.app.decoder.Input
import net.fieldcopy.app.decoder.Status
import net.fieldcopy.app.text.Availability
import net.fieldcopy.app.text.Task
import net.fieldcopy.app.text.Written
import net.fieldcopy.app.ui.AskHistory
import net.fieldcopy.app.ui.DecoderActions
import net.fieldcopy.app.ui.DecoderScreen
import net.fieldcopy.app.ui.Frame
import net.fieldcopy.app.ui.HistoryScreen
import net.fieldcopy.app.ui.Page
import net.fieldcopy.app.ui.SettingsScreen
import net.fieldcopy.app.ui.Sound
import net.fieldcopy.app.ui.Tuning
import net.fieldcopy.app.ui.VALUES
import net.fieldcopy.app.ui.WrittenText
import net.fieldcopy.app.ui.theme.FieldcopyTheme
import org.junit.Assert.assertEquals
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
        override fun clear() { called += "clear" }
        override fun copy(text: String) { called += text }
        override fun picture(out: FloatArray) = 0
        override fun change(patch: (Settings) -> Settings) { called += patch(Settings()).toString() }
        override fun write(task: Task) { called += task.name }
        override fun closeWritten() {}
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

    private fun show(page: Page, theme: Theme = Theme.Light, content: @Composable () -> Unit) = rule.setContent {
        FieldcopyTheme(theme, Settings().seed) { Frame(page, { called += it.name }, content) }
    }

    /** What slides up is a window of its own, which can't be drawn here, so this only draws what is in it. */
    private fun sheet(content: @Composable () -> Unit) = rule.setContent {
        FieldcopyTheme(Theme.Light, Settings().seed) {
            Surface(color = MaterialTheme.colorScheme.surfaceContainerLow) { Box(Modifier.padding(top = 24.dp)) { content() } }
        }
    }

    @Composable
    private fun Decoder(decoding: Decoding, written: Written? = null, sound: Sound = sound()) =
        DecoderScreen(decoding, Settings(nano = true), sound, listOf(Input("a", "Microphone"), Input("b", "USB")), true, written, actions)

    @Test
    fun decoder() {
        rule.mainClock.autoAdvance = false
        val sound = sound()
        show(Page.Decoder) { Decoder(listening, sound = sound) }
        rule.mainClock.advanceTimeBy(500)
        save("decoder")
        rule.onNodeWithText("Correct").performClick()
        rule.onNodeWithText("Stop").performClick()
        rule.onNodeWithText("History").performClick()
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

    @Test
    fun history() {
        val entries = listOf(Entry(1_798_632_840_000, text.trim()), Entry(1_798_546_500_000, "CQ POTA DE K4XYZ K4XYZ K"))
        show(Page.History) { HistoryScreen(entries, true, {}, {}) }
        save("history")
    }

    @Test
    fun settings() {
        show(Page.Settings) { SettingsScreen(Settings(nano = true, history = true), Availability.Ready("nano-v3"), "0.2.0", {}, {}, {}) }
        save("settings")
        assertEquals(1, rule.onAllNodesWithText("Model: nano-v3").fetchSemanticsNodes().size)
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
}
