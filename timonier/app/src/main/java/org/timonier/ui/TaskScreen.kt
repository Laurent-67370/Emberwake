package org.timonier.ui

import android.content.Intent
import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.timonier.MainActivity
import org.timonier.Runtime
import org.timonier.core.*
import java.text.DateFormat
import java.util.Date

@Composable
fun StateLabel(state: TaskState) {
    val color = when (state) {
        TaskState.SUCCEEDED -> if (androidx.compose.foundation.isSystemInDarkTheme()) Color(0xFF7DD3A0) else Color(0xFF1E7145)
        TaskState.FAILED -> MaterialTheme.colorScheme.error
        TaskState.AWAITING_INPUT -> MaterialTheme.colorScheme.secondary
        else -> MaterialTheme.colorScheme.onSurfaceVariant
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Box(Modifier.size(8.dp).background(color, CircleShape))
        Text(state.label, color = color, style = MaterialTheme.typography.labelLarge)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TaskScreen(activity: MainActivity, runtime: Runtime, task: Task) {
    LaunchedEffect(task.id) { runtime.show(task.id) }
    val events by runtime.events.collectAsStateWithLifecycle()
    val live by runtime.activity.collectAsStateWithLifecycle()
    val running by runtime.running.collectAsStateWithLifecycle()
    val leaving by runtime.waitingToLeave.collectAsStateWithLifecycle()
    val mine = running == task.id
    val log = if (events.first == task.id) events.second else emptyList()
    var showLog by rememberSaveable(task.id) { mutableStateOf(false) }
    var deleting by remember { mutableStateOf(false) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { StateLabel(task.state) },
                navigationIcon = { IconButton({ activity.shownTask = null }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Retour") } },
                actions = { IconButton({ share(activity, task, log) }) { Icon(Icons.Filled.Share, "Partager le résultat et le journal") } },
            )
        },
        bottomBar = { Controls(activity, runtime, task, mine, running != null) },
    ) { inner ->
        LazyColumn(Modifier.fillMaxSize().padding(inner), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item { Text(task.query, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold) }
            task.request?.let { r -> item(r.id) { RequestCard(runtime, task, r) } }
            if (mine && leaving) item {
                Panel {
                    Text("L'agent attend que vous quittiez Timonier pour continuer sur le téléphone.")
                    Button({ activity.moveTaskToBack(true) }) { Text("Le laisser continuer") }
                }
            }
            if (task.message.isNotBlank()) item { Text(task.message, color = if (task.state == TaskState.FAILED) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant) }
            if (mine && live.isNotBlank() && task.request == null) item {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.5.dp); Text(live)
                }
            }
            task.result?.let { item { ResultCard(runtime, task, it) } }
            task.evidence.lastOrNull { it.hasImage }?.let { e ->
                item { Shot(runtime, task, e, "Dernier écran vu par l'agent") }
            }
            if (task.steps.isNotEmpty()) item {
                Panel {
                    Text("Plan", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    task.steps.forEach { StepRow(it) }
                }
            }
            item {
                TextButton({ showLog = !showLog }) { Text(if (showLog) "Masquer le journal" else "Afficher le journal (${log.size})") }
            }
            if (showLog) items(log, key = { it.seq }) { e ->
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(DateFormat.getTimeInstance(DateFormat.MEDIUM).format(Date(e.time)), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("${kindLabel(e.kind)} : ${e.text}", style = MaterialTheme.typography.bodySmall)
                }
            }
            if (!mine) item { TextButton({ deleting = true }) { Text("Supprimer cette tâche", color = MaterialTheme.colorScheme.error) } }
        }
    }
    if (deleting) AlertDialog({ deleting = false }, title = { Text("Supprimer la tâche ?") }, text = { Text("Son résultat, son journal et ses captures seront effacés du téléphone.") },
        confirmButton = { TextButton({ deleting = false; activity.shownTask = null; runtime.delete(task.id) }) { Text("Supprimer") } },
        dismissButton = { TextButton({ deleting = false }) { Text("Garder") } })
}

private fun kindLabel(kind: String) = mapOf(
    "user" to "Vous", "state" to "État", "plan" to "Plan", "step" to "Étape", "step_done" to "Étape terminée", "step_failed" to "Étape échouée",
    "approval" to "Accord demandé", "approved" to "Autorisé", "denied" to "Refusé", "stale" to "Annulé", "question" to "Question",
    "action" to "Action", "replan" to "Nouveau plan", "correction" to "Correction", "result" to "Résultat",
)[kind] ?: kind

private fun share(activity: MainActivity, task: Task, log: List<Event>) {
    val text = buildString {
        appendLine(task.query).appendLine("État : ${task.state.label}")
        task.result?.let { appendLine().appendLine(it.answer) }
        appendLine().appendLine("Journal")
        log.forEach { appendLine("${DateFormat.getDateTimeInstance().format(Date(it.time))}  ${kindLabel(it.kind)} : ${it.text}") }
    }
    activity.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RequestCard(runtime: Runtime, task: Task, request: HumanRequest) {
    var text by rememberSaveable(request.id) { mutableStateOf("") }
    fun decide(ok: Boolean, rest: Boolean = false) = runtime.respond(task.id, request.id, Reply.Decision(ok, rest, text))
    Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large,
        color = if (request.sensitive) MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.secondaryContainer,
        contentColor = if (request.sensitive) MaterialTheme.colorScheme.onErrorContainer else MaterialTheme.colorScheme.onSecondaryContainer) {
        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(when { request.kind == RequestKind.QUESTION -> "L'agent a une question"; request.sensitive -> "Action sensible"; else -> "Autoriser cette action ?" }, style = MaterialTheme.typography.labelLarge)
            Text(request.text, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            if (request.reason.isNotBlank()) Text(request.reason)
            OutlinedTextField(text, { text = it }, Modifier.fillMaxWidth(), label = { Text(if (request.kind == RequestKind.QUESTION) "Votre réponse" else "Précision en cas de refus (facultatif)") })
            if (request.kind == RequestKind.QUESTION) Button({ runtime.respond(task.id, request.id, Reply.Answer(text.trim())) }, enabled = text.isNotBlank()) { Text("Répondre") }
            else {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedButton({ decide(false) }, Modifier.weight(1f).heightIn(min = 50.dp)) { Text("Refuser", color = LocalContentColor.current) }
                    Button({ decide(true) }, Modifier.weight(1f).heightIn(min = 50.dp)) { Text("Autoriser") }
                }
                if (!request.sensitive) TextButton({ decide(true, rest = true) }) { Text("Autoriser aussi la suite, sauf actions sensibles", color = MaterialTheme.colorScheme.onSecondaryContainer) }
            }
        }
    }
}

@Composable
private fun ResultCard(runtime: Runtime, task: Task, result: TaskResult) {
    var opened by remember { mutableStateOf<Evidence?>(null) }
    Panel {
        Text(if (task.state == TaskState.SUCCEEDED) "Résultat" else "Dernière vérification, incomplète", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        SelectionContainer { Text(result.answer) }
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        result.checks.forEach { c ->
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("${when (c.status) { "satisfied" -> "✓"; "unmet" -> "✕"; else -> "?" }}  ${c.requirement}", fontWeight = FontWeight.Medium)
                Text(c.explanation, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row { c.evidence.take(3).forEach { id ->
                    val e = task.evidence.firstOrNull { it.id == id && it.hasImage }
                    if (e != null) TextButton({ opened = e }) { Text("Preuve ${id.removePrefix("obs-")}") }
                } }
            }
        }
    }
    opened?.let { FullShot(runtime, task, it) { opened = null } }
}

@Composable
private fun picture(runtime: Runtime, task: Task, evidence: Evidence): ImageBitmap? {
    // Keeps the previous screen until the next one is decoded, rather than flash an empty one.
    var image by remember(task.id) { mutableStateOf<ImageBitmap?>(null) }
    LaunchedEffect(task.id, evidence.id) {
        withContext(Dispatchers.IO) { BitmapFactory.decodeFile(runtime.store.image(task.id, evidence.id).path)?.asImageBitmap() }?.let { image = it }
    }
    return image
}

@Composable
private fun Shot(runtime: Runtime, task: Task, evidence: Evidence, caption: String) {
    val image = picture(runtime, task, evidence)
    var full by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().clip(MaterialTheme.shapes.large).background(MaterialTheme.colorScheme.surfaceContainer).clickable { full = true }.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Box(Modifier.width(112.dp).heightIn(min = 120.dp, max = 230.dp)) {
            image?.let { Image(it, caption, Modifier.fillMaxWidth().clip(MaterialTheme.shapes.small), contentScale = ContentScale.FillWidth) }
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(caption, fontWeight = FontWeight.SemiBold)
            Text(evidence.context, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 5)
            Text("Touchez pour agrandir", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
        }
    }
    if (full) FullShot(runtime, task, evidence) { full = false }
}

@Composable
private fun FullShot(runtime: Runtime, task: Task, evidence: Evidence, close: () -> Unit) = Dialog(close, DialogProperties(usePlatformDefaultWidth = false)) {
    Box(Modifier.fillMaxSize().clickable(onClickLabel = "Fermer", onClick = close).padding(20.dp), contentAlignment = Alignment.Center) {
        picture(runtime, task, evidence)?.let { Image(it, evidence.context, contentScale = ContentScale.Fit) }
    }
}

@Composable
private fun StepRow(step: Step) {
    val dropped = step.status == StepStatus.DROPPED
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(Modifier.width(20.dp).padding(top = 2.dp), contentAlignment = Alignment.Center) {
            if (step.status == StepStatus.RUNNING) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
            else Text(when (step.status) { StepStatus.SUCCEEDED -> "✓"; StepStatus.FAILED -> "✕"; StepStatus.DROPPED -> "–"; else -> "○" },
                color = if (step.status == StepStatus.FAILED) MaterialTheme.colorScheme.error else muted)
        }
        Column {
            Text(step.title, color = if (dropped) muted else LocalContentColor.current, textDecoration = if (dropped) TextDecoration.LineThrough else null)
            if (step.summary.isNotBlank()) Text(step.summary, style = MaterialTheme.typography.bodySmall, color = muted)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Controls(activity: MainActivity, runtime: Runtime, task: Task, mine: Boolean, busy: Boolean) {
    var instruction by rememberSaveable(task.id) { mutableStateOf("") }
    var writing by rememberSaveable(task.id) { mutableStateOf(false) }
    var pausing by remember(task.id, task.state) { mutableStateOf(false) }
    if (task.state.isFinal && task.target != TargetKind.BROWSER) return
    Surface(color = MaterialTheme.colorScheme.surfaceContainerHigh) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().imePadding().padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (writing && !task.state.isFinal) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(instruction, { instruction = it }, Modifier.weight(1f), label = { Text("Nouvelle consigne") })
                Button({ runtime.instruct(task.id, instruction.trim()); instruction = ""; writing = false }, enabled = instruction.isNotBlank()) { Text("Envoyer") }
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (mine) {
                    Button({ runtime.stop(task.id) }, colors = ButtonDefaults.buttonColors(MaterialTheme.colorScheme.error, MaterialTheme.colorScheme.onError)) { Text("Arrêter") }
                    OutlinedButton({ pausing = true; runtime.pause(task.id) }, enabled = !pausing) { Text(if (pausing) "Pause…" else "Pause") }
                } else if (task.state.canResume) {
                    Button({ runtime.resume(task.id, activity) }, enabled = !busy) { Text("Reprendre") }
                    TextButton({ runtime.stop(task.id) }) { Text("Abandonner") }
                }
                if (!task.state.isFinal && !writing) TextButton({ writing = true }) { Text("Consigne") }
                if (task.target == TargetKind.BROWSER && (!mine || task.state.isActive)) TextButton({
                    if (mine) runtime.pause(task.id)
                    activity.takeOver(true)
                }) { Text("Navigateur") }
            }
        }
    }
}
