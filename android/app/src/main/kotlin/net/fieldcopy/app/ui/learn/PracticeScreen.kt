package net.fieldcopy.app.ui.learn

import androidx.annotation.DrawableRes
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import kotlin.math.roundToInt
import net.fieldcopy.app.R
import net.fieldcopy.app.learn.ALL
import net.fieldcopy.app.learn.ALL_CODES
import net.fieldcopy.app.learn.CODE_LEVELS
import net.fieldcopy.app.learn.CodeGroup
import net.fieldcopy.app.learn.Experience
import net.fieldcopy.app.learn.Lesson
import net.fieldcopy.app.learn.Track
import net.fieldcopy.app.ui.Chips
import net.fieldcopy.app.ui.Hint
import net.fieldcopy.app.ui.Page
import net.fieldcopy.app.ui.PageButton
import net.fieldcopy.app.ui.Symbol
import net.fieldcopy.app.ui.Title
import net.fieldcopy.app.ui.theme.success

/** What Practice has. */
enum class Activity(val label: String, val text: String, @param:DrawableRes val icon: Int) {
    Falling(
        "Falling signals",
        "Type each character before its signal reaches the bottom. It gets faster as you go.",
        R.drawable.ic_keyboard_double_arrow_down,
    ),
    Words("Word copy", "Listen to a word or callsign and type what you hear.", R.drawable.ic_hearing),
    Speed(
        "Speed",
        "Copy words that speed up as you get them right, and find out how fast you can copy.",
        R.drawable.ic_speed,
    ),
    Keying("Keying", "Send characters and words with a key or paddles, and see your timing.", R.drawable.ic_touch_app),
    Contacts("Contacts", "Work made-up stations: one contact, a contest or a pile-up.", R.drawable.ic_forum),
}

private enum class Part { Learn, Practice, Reference }

private val EDGES = PaddingValues(16.dp, 16.dp, 16.dp, 88.dp)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PracticeScreen(
    study: Studying,
    onLesson: (Track, Int) -> Unit,
    onActivity: (Activity) -> Unit,
    onImport: () -> Unit,
) = Column(Modifier.fillMaxSize()) {
    TopAppBar(
        title = { Title("Practice") },
        actions = {
            SilentButton(study)
            PageButton(Page.Settings)
        },
    )
    if (study.progress.experience == null) return@Column Welcome(onImport) { x -> study.learn { it.copy(experience = x) } }
    // The levels, or for those who know them, the activities.
    var part by rememberSaveable { mutableStateOf(if (study.progress.experience == Experience.New) Part.Learn else Part.Practice) }
    PrimaryTabRow(part.ordinal) {
        for (x in Part.entries) Tab(x == part, { part = x }, text = { Text(x.name) })
    }
    Box(Modifier.fillMaxSize(), Alignment.TopCenter) {
        when (part) {
            Part.Learn -> Learn(study, onLesson)
            Part.Practice -> Activities(study, onActivity)
            Part.Reference -> Reference(study.sound)
        }
    }
}

/** Asked once. */
@Composable
private fun Welcome(onImport: () -> Unit, onAnswer: (Experience) -> Unit) = Box(Modifier.fillMaxSize(), Alignment.TopCenter) {
    Column(
        Modifier.verticalScroll(rememberScrollState()).widthIn(max = 600.dp).padding(EDGES),
        Arrangement.spacedBy(12.dp),
    ) {
        Text(
            "How much Morse code do you know?",
            Modifier.fillMaxWidth().padding(vertical = 16.dp).semantics { heading() },
            style = MaterialTheme.typography.headlineSmall,
            textAlign = TextAlign.Center,
        )
        Entry("I'm new to it", "Start with two letters and learn a few more in each level.", R.drawable.ic_school) {
            onAnswer(Experience.New)
        }
        Entry(
            "I know the alphabet",
            "Practice with every letter and number, get faster and learn prosigns. All levels are open.",
            R.drawable.ic_speed,
        ) { onAnswer(Experience.Alphabet) }
        Row(Modifier.fillMaxWidth(), Arrangement.Center, Alignment.CenterVertically) {
            TextButton({ onAnswer(Experience.Skipped) }) { Text("Skip") }
            TextButton(onImport) { Text("Import a backup") }
        }
        Hint("You can change this later in Settings.", Modifier.align(Alignment.CenterHorizontally))
    }
}

@Composable
private fun Entry(name: String, text: String, @DrawableRes icon: Int, detail: String = "", onClick: () -> Unit) =
    Surface(onClick, Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surfaceContainer) {
        Row(Modifier.padding(16.dp), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
            Surface(Modifier.size(56.dp), MaterialTheme.shapes.large, MaterialTheme.colorScheme.secondaryContainer) {
                Box(contentAlignment = Alignment.Center) { Symbol(icon, null, Modifier.size(28.dp)) }
            }
            Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
                Text(name, style = MaterialTheme.typography.titleMedium)
                Hint(text)
                if (detail.isNotEmpty()) Text(detail, style = MaterialTheme.typography.labelLarge)
            }
            Symbol(R.drawable.ic_chevron_right)
        }
    }

@Composable
private fun Activities(study: Studying, onActivity: (Activity) -> Unit) =
    LazyColumn(Modifier.widthIn(max = 720.dp), contentPadding = EDGES, verticalArrangement = Arrangement.spacedBy(12.dp)) {
        val (points, speed) = study.progress.let { it.points to it.speed }
        items(Activity.entries.size) { i ->
            val activity = Activity.entries[i]
            val best = when (activity) {
                Activity.Falling -> if (points.falling > 0) "Best ${points.falling}" else ""
                Activity.Words -> bests("words" to points.words, "callsigns" to points.callsigns)
                Activity.Speed -> if (speed.wpm > 0) "Best $speed" else ""
                Activity.Keying -> bests("characters" to points.keyedCharacters, "words" to points.keyedWords)
                Activity.Contacts ->
                    bests("contact" to points.contact, "contest" to points.contest, "pile-up" to points.pileup)
            }
            Entry(activity.label, activity.text, activity.icon, best) { onActivity(activity) }
        }
    }

private fun bests(vararg all: Pair<String, Int>) = all.filter { it.second > 0 }
    .joinToString(", ", if (all.any { it.second > 0 }) "Best " else "") { (name, points) -> "$name $points" }

private data class Level(
    val track: Track,
    val index: Int,
    val number: Int,
    val done: Boolean,
    val open: Boolean,
    val score: Double?,
    val current: Boolean,
)

@Composable
private fun Learn(study: Studying, onLesson: (Track, Int) -> Unit) {
    val progress = study.progress
    var codes by rememberSaveable { mutableStateOf(false) }
    val track = if (codes) Track.Codes else Track.entries.first { it.order == progress.mode }
    val count = if (codes) ALL_CODES.count(progress::isLearned) else progress.mastered
    val all = if (codes) ALL_CODES.size else ALL.length
    val levels = if (codes) {
        val first = CODE_LEVELS.indices.firstOrNull { !progress.isCodeLevelDone(it) }
        CODE_LEVELS.mapIndexed { i, level ->
            Level(track, i, level.number, progress.isCodeLevelDone(i), progress.isCodeLevelUnlocked(i), progress.scores.codes[i], i == first)
        }
    } else {
        val order = progress.mode
        val first = order.levels.indices.firstOrNull { !progress.isDone(order, it) }
        order.levels.indices.map { i ->
            Level(track, i, i + 1, progress.isDone(order, i), progress.isUnlocked(order, i), progress.scores.of(order)[i], i == first)
        }
    }
    LazyColumn(Modifier.widthIn(max = 720.dp), contentPadding = EDGES, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            Column(Modifier.padding(bottom = 8.dp), Arrangement.spacedBy(8.dp)) {
                Chips(Track.entries, track, Track::label) { x ->
                    codes = x == Track.Codes
                    x.order?.let { order -> study.learn { it.copy(mode = order) } }
                }
                Hint("$count of $all ${if (codes) "learned" else "mastered"}")
                LinearProgressIndicator({ count.toFloat() / all }, Modifier.fillMaxWidth())
            }
        }
        if (codes) for (group in CodeGroup.entries) {
            item(group.name) {
                Column(Modifier.padding(top = 16.dp), Arrangement.spacedBy(4.dp)) {
                    Text(group.label, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium)
                    Hint(group.text)
                }
            }
            levels(levels.filter { CODE_LEVELS[it.index].group == group }, onLesson)
        } else {
            item { Fold("How to learn Morse code") { HowToLearn(study.sound) } }
            levels(levels, onLesson)
        }
    }
}

private fun LazyListScope.levels(levels: List<Level>, onLesson: (Track, Int) -> Unit) =
    itemsIndexed(levels, { _, x -> "${x.track} ${x.index}" }) { _, x -> LevelRow(x) { onLesson(x.track, x.index) } }

@Composable
private fun LevelRow(level: Level, onStart: () -> Unit) =
    Surface(Modifier.fillMaxWidth(), MaterialTheme.shapes.large, MaterialTheme.colorScheme.surfaceContainer) {
        Row(
            Modifier.heightIn(min = 64.dp).padding(start = 16.dp, end = 8.dp).alpha(if (level.open) 1f else 0.5f),
            Arrangement.spacedBy(8.dp),
            Alignment.CenterVertically,
        ) {
            Hint("${level.number}", Modifier.width(24.dp))
            val order = level.track.order
            if (order != null) Text(
                order.levels[level.index],
                Modifier.weight(1f),
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = 0.35.em,
            ) else FlowRow(Modifier.weight(1f).padding(vertical = 8.dp), Arrangement.spacedBy(14.dp), Arrangement.spacedBy(2.dp)) {
                for (code in CODE_LEVELS[level.index].items) CodeText(code.id, style = MaterialTheme.typography.bodyLarge)
            }
            level.score?.let { Hint("${(it * 100).roundToInt()}%") }
            if (level.done) Icon(
                painterResource(R.drawable.ic_check_circle_fill),
                "Complete",
                Modifier.size(20.dp),
                MaterialTheme.colorScheme.success,
            )
            val label = if (level.done) "Practice" else "Start"
            when {
                !level.open -> Symbol(R.drawable.ic_lock, "Locked", Modifier.padding(12.dp))
                level.current -> Button(onStart) { Text(label) }
                else -> TextButton(onStart) { Text(label) }
            }
        }
    }

/** A level or an activity that is open. */
sealed interface Exercise {
    data class Level(val lesson: Lesson) : Exercise

    data class Other(val activity: Activity) : Exercise
}

/** An open level or activity, over the whole screen. */
@Composable
fun ExerciseScreen(exercise: Exercise, study: Studying, onChange: (Exercise?) -> Unit) {
    val exit = { onChange(null) }
    when (exercise) {
        is Exercise.Level -> {
            val (track, level) = exercise.lesson.let { it.track to it.level }
            // Another lesson starts anew.
            key(exercise.lesson) {
                LessonScreen(
                    exercise.lesson,
                    study,
                    exit,
                    onAgain = { onChange(Exercise.Level(Lesson(track, level, study.progress))) },
                    onNext = { onChange(Exercise.Level(Lesson(track, level + 1, study.progress))) },
                )
            }
        }
        is Exercise.Other -> when (exercise.activity) {
            Activity.Falling -> FallingScreen(study, exit)
            Activity.Words -> CopyScreen(study, exit)
            Activity.Speed -> SpeedScreen(study, exit)
            Activity.Keying -> KeyingScreen(study, exit)
            Activity.Contacts -> QsoScreen(study, exit)
        }
    }
}
