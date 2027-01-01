package net.fieldcopy.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import net.fieldcopy.app.R

/** A line that was only ended because it was full. */
private val WRAPPED = Regex("(?<=[^\n]{55})([^\\s])\n(?=[^\\s=])")

/** The text is long, so it is only drawn where it is looked at. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Licenses(load: () -> String, onClose: () -> Unit) = Column(Modifier.fillMaxSize()) {
    BackHandler(onBack = onClose)
    TopAppBar(
        title = { Title("Licenses") },
        navigationIcon = { IconButton(onClose) { Symbol(R.drawable.ic_arrow_back, "Back") } },
    )
    val parts by produceState(emptyList<String>()) {
        value = withContext(Dispatchers.IO) { load().replace(WRAPPED, "$1 ").split(Regex("\n\\s*\n")).map(String::trim).filter(String::isNotEmpty) }
    }
    LazyColumn(contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 88.dp)) {
        items(parts) { Text(it, Modifier.padding(bottom = 12.dp), style = MaterialTheme.typography.bodySmall) }
    }
}
