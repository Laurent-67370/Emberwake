package org.timonier.ui

import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.provider.Settings as AndroidSettings
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import org.timonier.BuildConfig
import org.timonier.MainActivity
import org.timonier.Runtime
import org.timonier.core.*
import org.timonier.data.PROVIDERS
import org.timonier.data.Settings
import org.timonier.target.PhoneService
import org.timonier.target.toJpeg

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun SettingsScreen(activity: MainActivity, runtime: Runtime, settings: Settings, close: () -> Unit) {
    val config by settings.config.collectAsStateWithLifecycle()
    val phone by PhoneService.connected.collectAsStateWithLifecycle()
    val running by runtime.running.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var url by rememberSaveable { mutableStateOf(config.endpoint.baseUrl) }
    // Kept out of saved state so that the key is never written anywhere unencrypted.
    var key by remember { mutableStateOf(config.endpoint.apiKey) }
    var general by rememberSaveable { mutableStateOf(config.endpoint.generalModel) }
    var planning by rememberSaveable { mutableStateOf(config.endpoint.planningModel) }
    var split by rememberSaveable { mutableStateOf(config.endpoint.planningModel != config.endpoint.generalModel) }
    var custom by rememberSaveable { mutableStateOf(PROVIDERS.none { it.baseUrl == config.endpoint.baseUrl }) }
    var models by remember { mutableStateOf<List<String>>(emptyList()) }
    var picking by remember { mutableStateOf<Route?>(null) }
    var busy by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var guide by rememberSaveable { mutableStateOf(false) }
    var cleared by remember { mutableStateOf(false) }

    val draft = Endpoint(url.trim(), key.trim(), (if (split) planning else general).trim(), general.trim())
    val provider = if (custom) PROVIDERS.last() else PROVIDERS.firstOrNull { it.baseUrl == url } ?: PROVIDERS.last()
    val client = HttpLlm({ draft }, retries = 1)

    fun work(label: String, block: suspend () -> Unit) {
        busy = label; error = ""
        scope.launch {
            try { block() } catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Erreur inattendue." } finally { busy = "" }
        }
    }

    Scaffold(topBar = {
        TopAppBar(title = { Text("Réglages", fontWeight = FontWeight.Bold) }, navigationIcon = { IconButton(close) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Retour") } })
    }) { inner ->
        Column(Modifier.fillMaxSize().padding(inner).imePadding().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Panel {
                Title("Modèle d'IA")
                Text("Le fournisseur reçoit vos demandes et les captures d'écran, et peut facturer les appels.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    PROVIDERS.forEach { p ->
                        FilterChip(provider == p, {
                            if (provider != p) {
                                // A key must never follow to another provider.
                                custom = p.baseUrl.isEmpty(); url = p.baseUrl; key = ""; general = ""; planning = ""; models = emptyList(); error = ""
                            }
                        }, { Text(p.name) })
                    }
                }
                if (custom) OutlinedTextField(url, { url = it; models = emptyList() }, Modifier.fillMaxWidth(), singleLine = true, label = { Text("Adresse compatible OpenAI") },
                    placeholder = { Text("https://…/v1") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
                else TextButton({ activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(provider.keyPage))) }) { Text("Obtenir une clé ${provider.name}") }
                OutlinedTextField(key, { key = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(if (custom) "Clé API (si nécessaire)" else "Clé API") },
                    visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
                    supportingText = { Text("Chiffrée sur ce téléphone.") })
                fun pick(route: Route) = if (models.isNotEmpty()) picking = route else work("Chargement des modèles…") { models = client.models(); picking = route }
                ModelField(if (split) "Modèle qui voit et agit" else "Modèle (doit accepter les images)", general, { general = it }, busy.isEmpty() && url.isNotBlank()) { pick(Route.GENERAL) }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text("Un autre modèle pour planifier et vérifier", Modifier.weight(1f)); Switch(split, { split = it; if (it && planning.isBlank()) planning = general })
                }
                if (split) ModelField("Modèle qui planifie", planning, { planning = it }, busy.isEmpty() && url.isNotBlank()) { pick(Route.PLANNING) }
                Button({
                    work("Test en cours…") {
                        check(client)
                        settings.save(settings.config.value.copy(endpoint = draft, verified = true))
                    }
                }, Modifier.fillMaxWidth().heightIn(min = 52.dp), enabled = busy.isEmpty() && draft.ready && running == null) { Text(busy.ifBlank { "Tester et enregistrer" }) }
                if (running != null) Text("Arrêtez la tâche en cours pour changer de modèle.", style = MaterialTheme.typography.bodySmall)
                if (error.isNotBlank()) Text(error, color = MaterialTheme.colorScheme.error)
                if (config.verified && draft == config.endpoint && error.isBlank() && busy.isBlank()) {
                    Text("✓ Le modèle voit les images et sait agir.", fontWeight = FontWeight.Medium)
                    FilledTonalButton(close, Modifier.fillMaxWidth().heightIn(min = 52.dp)) { Text("Créer une tâche") }
                }
            }
            if (BuildConfig.PHONE) Panel {
                Title("Accès à l'écran du téléphone")
                Text(if (phone != null) "✓ Activé. L'écran n'est lu que pendant une tâche « Ce téléphone »." else "Facultatif. Nécessaire seulement pour agir dans vos apps. Le navigateur isolé s'en passe.")
                OutlinedButton({ if (phone != null) openAccessibility(activity) else guide = true }) { Text(if (phone != null) "Gérer ou désactiver" else "Activer") }
            }
            Panel {
                Title("Limite par tâche")
                var limit by remember { mutableFloatStateOf(config.maxPredictions.toFloat()) }
                Text("${limit.toInt()} décisions au maximum, pour borner la durée et le coût.")
                Slider(limit, { limit = it }, valueRange = 10f..300f, steps = 28, onValueChangeFinished = { settings.save(settings.config.value.copy(maxPredictions = limit.toInt())) })
            }
            Panel {
                Title("Navigateur isolé")
                Text("Ses cookies et connexions restent entre les tâches, à l'écart de votre navigateur habituel.")
                OutlinedButton({ activity.clearBrowser(); cleared = true }, enabled = running == null && !cleared) { Text(if (cleared) "Navigation effacée" else "Effacer la navigation") }
            }
            Text("Timonier ${BuildConfig.VERSION_NAME}. Portage indépendant du fonctionnement de NOCA (NVIDIA-Labs Open Computer Agent). Ni affilié à NVIDIA, ni approuvé par elle.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    picking?.let { route ->
        ModelPicker(models, { picking = null }) { if (route == Route.GENERAL) general = it else planning = it; picking = null }
    }
    if (guide) PhoneAccessDialog(activity) { guide = false }
}

@Composable
private fun Title(text: String) = Text(text, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)

@Composable
private fun ModelField(label: String, value: String, change: (String) -> Unit, enabled: Boolean, pick: () -> Unit) =
    OutlinedTextField(value, change, Modifier.fillMaxWidth(), singleLine = true, label = { Text(label) }, trailingIcon = { TextButton(pick, enabled = enabled) { Text("Choisir") } })

@Composable
private fun ModelPicker(models: List<String>, close: () -> Unit, choose: (String) -> Unit) {
    var filter by remember { mutableStateOf("") }
    AlertDialog(close, title = { Text("Choisir un modèle") }, confirmButton = { TextButton(close) { Text("Fermer") } }, text = {
        Column {
            OutlinedTextField(filter, { filter = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text("Filtrer") })
            Text("Prenez un modèle qui accepte les images. Le test le vérifiera.", Modifier.padding(vertical = 8.dp), style = MaterialTheme.typography.bodySmall)
            val found = models.filter { it.contains(filter.trim(), ignoreCase = true) }
            if (found.isEmpty()) Text("Aucun modèle trouvé.")
            LazyColumn(Modifier.heightIn(max = 360.dp)) {
                items(found) { Text(it, Modifier.fillMaxWidth().clickable(role = Role.Button) { choose(it) }.padding(vertical = 14.dp)) }
            }
        }
    })
}

private fun openAccessibility(activity: MainActivity) = activity.startActivity(Intent(AndroidSettings.ACTION_ACCESSIBILITY_SETTINGS))

@Composable
fun PhoneAccessDialog(activity: MainActivity, close: () -> Unit) = AlertDialog(
    close,
    title = { Text("Activer l'accès à l'écran") },
    text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Timonier utilise le service d'accessibilité d'Android pour lire l'écran, le capturer et toucher à votre place. Il ne le fait que pendant une tâche que vous lancez. Les captures sont envoyées au fournisseur de modèle choisi.")
            Text("1. Ouvrez Accessibilité, puis « Applications installées » ou « Services téléchargés ».\n2. Touchez Timonier et activez-le.")
            Text("« Paramètre restreint » s'affiche ? Ouvrez les infos de l'app, puis le menu ⋮, et touchez « Autoriser les paramètres restreints ». Recommencez ensuite.")
            TextButton({ activity.startActivity(Intent(AndroidSettings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${activity.packageName}"))) }) { Text("Infos de l'app") }
        }
    },
    confirmButton = { Button({ close(); openAccessibility(activity) }) { Text("Ouvrir Accessibilité") } },
    dismissButton = { TextButton(close) { Text("Annuler") } },
)

/** Proves the two things a task needs: forced tool calls on both routes, and real vision on the general one. */
private suspend fun check(client: HttpLlm) {
    val colors = mapOf("red" to 0xFFD32F2F.toInt(), "green" to 0xFF2E9E44.toInt(), "blue" to 0xFF1E4FD8.toInt())
    val (expected, value) = colors.entries.random()
    val image = Bitmap.createBitmap(256, 256, Bitmap.Config.ARGB_8888).apply { eraseColor(value) }.toJpeg()
    val report = Tool("report_color", "Report the color that fills the image.", JSONObject()
        .put("type", "object").put("required", JSONArray(listOf("color")))
        .put("properties", JSONObject().put("color", JSONObject().put("type", "string").put("enum", JSONArray(colors.keys.toList())))))
    try {
        val seen = client.call(Route.GENERAL, "Reply with a tool call.", "Which color fills the image?", image, listOf(report)) {}
        if (!seen.args.optString("color").equals(expected, ignoreCase = true)) throw ModelError("Ce modèle répond, mais ne voit pas les images. Choisissez un modèle multimodal.")
        client.call(Route.PLANNING, "Reply with a tool call.", "Report the color red.", null, listOf(report)) {}
    } catch (e: InvalidCall) {
        throw ModelError("Ce modèle ne sait pas appeler d'outils. Choisissez-en un autre.")
    }
}
