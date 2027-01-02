package org.timonier.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import org.timonier.BuildConfig
import org.timonier.MainActivity
import org.timonier.Runtime
import org.timonier.core.Autonomy
import org.timonier.core.TargetKind
import org.timonier.core.Task
import org.timonier.data.Settings
import org.timonier.target.PhoneService

@Composable
fun AppUi(activity: MainActivity, runtime: Runtime, settings: Settings) = TimonierTheme {
    var inSettings by rememberSaveable { mutableStateOf(false) }
    val tasks by runtime.tasks.collectAsStateWithLifecycle()
    val shown = tasks.firstOrNull { it.id == activity.shownTask }
    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        when {
            activity.handsOn -> HandsOnBar(activity, runtime, shown)
            shown != null -> TaskScreen(activity, runtime, shown)
            inSettings -> { BackHandler { inSettings = false }; SettingsScreen(activity, runtime, settings) { inSettings = false } }
            else -> HomeScreen(activity, runtime, settings, tasks) { inSettings = true }
        }
    }
}

/** Shown under the browser while the person is using it. */
@Composable
private fun HandsOnBar(activity: MainActivity, runtime: Runtime, task: Task?) {
    val running by runtime.running.collectAsStateWithLifecycle()
    Box(Modifier.fillMaxSize().navigationBarsPadding(), contentAlignment = Alignment.BottomCenter) {
        Row(Modifier.fillMaxWidth().height(MainActivity.BAR_DP.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Vous avez la main", Modifier.weight(1f), fontWeight = FontWeight.SemiBold)
            TextButton({ activity.takeOver(false) }) { Text("Fermer") }
            if (task?.state?.canResume == true && running == null) Button({ activity.takeOver(false); runtime.resume(task.id, activity) }) { Text("Rendre la main") }
        }
    }
}

private val examples = mapOf(
    TargetKind.BROWSER to listOf(
        "Ouvre fr.wikipedia.org et résume l'article du jour.",
        "Trouve sur Wikipédia l'année de construction du phare de Cordouan.",
    ),
    TargetKind.PHONE to listOf(
        "Regarde l'écran d'accueil et décris ce qui est visible, sans rien modifier.",
        "Dans les paramètres, indique-moi la version d'Android, sans rien modifier.",
    ),
)

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun HomeScreen(activity: MainActivity, runtime: Runtime, settings: Settings, tasks: List<Task>, openSettings: () -> Unit) {
    val config by settings.config.collectAsStateWithLifecycle()
    val phone by PhoneService.connected.collectAsStateWithLifecycle()
    val running by runtime.running.collectAsStateWithLifecycle()
    var query by rememberSaveable { mutableStateOf("") }
    var guide by rememberSaveable { mutableStateOf(false) }

    Scaffold(topBar = {
        TopAppBar(
            title = { Text("Timonier", fontWeight = FontWeight.Bold) },
            actions = { IconButton(openSettings) { Icon(Icons.Filled.Settings, "Réglages") } },
        )
    }) { inner ->
        LazyColumn(Modifier.fillMaxSize().padding(inner).imePadding(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (!config.endpoint.ready) item {
                Panel {
                    Text("Bienvenue à bord", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    Text("Décrivez une tâche, un agent la planifie, l'exécute à l'écran et vérifie son résultat. Vous gardez la barre : il demande votre accord avant d'agir.")
                    Text("Il faut d'abord relier un modèle d'IA. Une clé NVIDIA, OpenRouter ou OpenAI suffit.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Button(openSettings, Modifier.fillMaxWidth().heightIn(min = 52.dp)) { Text("Relier un modèle") }
                }
            } else item {
                Panel {
                    OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth(), label = { Text("Que doit faire l'agent ?") }, minLines = 3,
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                    if (BuildConfig.PHONE) SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                        TargetKind.entries.forEachIndexed { i, t ->
                            SegmentedButton(config.target == t, { settings.save(config.copy(target = t)) }, SegmentedButtonDefaults.itemShape(i, 2)) { Text(t.label, maxLines = 1) }
                        }
                    }
                    Text(
                        if (config.target == TargetKind.BROWSER) "Il travaille dans un navigateur séparé, sans accès à vos apps ni à vos comptes."
                        else "Il voit et touche l'écran de ce téléphone. Les captures partent chez votre fournisseur de modèle : fermez ce qui est confidentiel.",
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    AutonomyPicker(config.autonomy) { settings.save(config.copy(autonomy = it)) }
                    if (config.target == TargetKind.PHONE && phone == null)
                        Button({ guide = true }, Modifier.fillMaxWidth().heightIn(min = 52.dp)) { Text("Activer l'accès à l'écran") }
                    else Button({
                        activity.requestNotifications()
                        activity.shownTask = runtime.start(query, config.target, config.autonomy, activity)
                        query = ""
                    }, Modifier.fillMaxWidth().heightIn(min = 52.dp), enabled = query.isNotBlank() && running == null) { Text("Lancer la tâche") }
                    if (running != null) Text("Une tâche est déjà en cours.", style = MaterialTheme.typography.bodySmall)
                    if (query.isBlank()) {
                        Text("Pour essayer", style = MaterialTheme.typography.labelLarge)
                        examples.getValue(config.target).forEach { SuggestionChip({ query = it }, { Text(it, Modifier.padding(vertical = 8.dp)) }) }
                    }
                }
            }
            if (tasks.isNotEmpty()) item { Text("Tâches", Modifier.padding(top = 8.dp), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) }
            items(tasks, key = { it.id }) { t ->
                Card({ activity.shownTask = t.id }, Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(MaterialTheme.colorScheme.surfaceContainer)) {
                    Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(t.query, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            StateLabel(t.state)
                        }
                        Icon(Icons.Filled.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
    if (guide) PhoneAccessDialog(activity) { guide = false }
}

@Composable
private fun AutonomyPicker(value: Autonomy, change: (Autonomy) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        Row(Modifier.fillMaxWidth().clickable { open = true }.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Autonomie : ${value.label}", fontWeight = FontWeight.SemiBold)
                Text(value.detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text("Changer", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge)
        }
        DropdownMenu(open, { open = false }) {
            Autonomy.entries.forEach { a ->
                DropdownMenuItem({
                    Column(Modifier.padding(vertical = 8.dp)) {
                        Text(a.label, fontWeight = FontWeight.SemiBold)
                        Text(a.detail, style = MaterialTheme.typography.bodySmall)
                    }
                }, { change(a); open = false })
            }
        }
    }
}

@Composable
fun Panel(content: @Composable ColumnScope.() -> Unit) = Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surfaceContainer) {
    Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp), content = content)
}
