package net.fieldcopy.app

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import net.fieldcopy.app.data.History
import net.fieldcopy.app.data.Settings
import net.fieldcopy.app.data.Store
import net.fieldcopy.app.decoder.Input
import net.fieldcopy.app.decoder.Inputs
import net.fieldcopy.app.decoder.Listener
import net.fieldcopy.app.text.Availability
import net.fieldcopy.app.text.Nano
import net.fieldcopy.app.text.Task
import net.fieldcopy.app.ui.AskHistory
import net.fieldcopy.app.ui.DecoderActions
import net.fieldcopy.app.ui.DecoderScreen
import net.fieldcopy.app.ui.Frame
import net.fieldcopy.app.ui.HistoryScreen
import net.fieldcopy.app.ui.Page
import net.fieldcopy.app.ui.SettingsScreen
import net.fieldcopy.app.ui.Sound
import net.fieldcopy.app.ui.theme.FieldcopyTheme
import net.fieldcopy.app.ui.theme.isDark

class MainActivity : ComponentActivity(), DecoderActions {
    private val inputs = mutableStateOf(emptyList<Input>())
    private var writing: Job? = null

    /** The notification has a button to stop. Listening also works if it isn't allowed. */
    private val ask = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { answers ->
        if (answers[Manifest.permission.RECORD_AUDIO] == true) Listener.start(this) else Listener.denied()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Store.open(this)
        History.open(this)
        Listener.load(Store.settings.value.mode)
        lifecycleScope.launch(Dispatchers.IO) { History.load() }
        setContent {
            val settings by Store.settings.collectAsStateWithLifecycle()
            val dark = settings.theme.isDark()
            SideEffect {
                val clear = android.graphics.Color.TRANSPARENT
                val bars = if (dark) SystemBarStyle.dark(clear) else SystemBarStyle.light(clear, clear)
                enableEdgeToEdge(bars, bars)
            }
            FieldcopyTheme(settings.theme, settings.seed) {
                var page by rememberSaveable { mutableStateOf(Page.Decoder) }
                val sound = remember { Sound() }
                val nano by Nano.availability.collectAsStateWithLifecycle()
                BackHandler(page != Page.Decoder) { page = Page.Decoder }
                LaunchedEffect(page) { if (page == Page.Settings || settings.nano) Nano.check() }
                Frame(page, { page = it }) {
                    when (page) {
                        Page.Decoder -> {
                            val decoding by Listener.decoding.collectAsStateWithLifecycle()
                            val written by Nano.written.collectAsStateWithLifecycle()
                            val able = settings.nano && nano is Availability.Ready
                            DecoderScreen(decoding, settings, sound, inputs.value, able, written, this)
                        }
                        Page.History -> {
                            val entries by History.entries.collectAsStateWithLifecycle()
                            HistoryScreen(entries, settings.history == true, ::copy) { id ->
                                lifecycleScope.launch(Dispatchers.IO) { History.delete(id) }
                            }
                        }
                        Page.Settings -> SettingsScreen(
                            settings,
                            nano,
                            BuildConfig.VERSION_NAME,
                            ::change,
                            onDownload = { lifecycleScope.launch { Nano.download() } },
                            onDeleteHistory = { lifecycleScope.launch(Dispatchers.IO) { History.deleteAll() } },
                        )
                    }
                }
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
        }
    }

    override fun write(task: Task) {
        val decoding = Listener.decoding.value
        writing?.cancel()
        writing = lifecycleScope.launch { Nano.write(task, decoding.copy.text + decoding.pending.text) }
    }

    override fun closeWritten() {
        writing?.cancel()
        Nano.close()
    }
}
