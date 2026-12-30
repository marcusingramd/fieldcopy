package net.fieldcopy.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.runtime.Composable
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import net.fieldcopy.app.R
import net.fieldcopy.app.data.Theme

@OptIn(ExperimentalTextApi::class)
private val sans = FontFamily(
    listOf(400, 500, 600, 700).map { weight ->
        Font(
            R.font.national_park,
            FontWeight(weight),
            variationSettings = FontVariation.Settings(FontVariation.weight(weight)),
        )
    },
)
private val mono = FontFamily(Font(R.font.plex_mono, FontWeight.Medium))

/** Decoded text. */
val copyStyle = TextStyle(fontFamily = mono, fontWeight = FontWeight.Medium, fontSize = 22.sp, lineHeight = 32.sp)

private val typography = Typography(fontFamily = sans)

@Composable
fun Theme.isDark() = when (this) {
    Theme.System -> isSystemInDarkTheme()
    Theme.Light -> false
    Theme.Dark -> true
}

@Composable
fun FieldcopyTheme(theme: Theme, seed: Seed, content: @Composable () -> Unit) = MaterialTheme(
    colorScheme = if (theme.isDark()) seed.dark else seed.light,
    typography = typography,
    content = content,
)
