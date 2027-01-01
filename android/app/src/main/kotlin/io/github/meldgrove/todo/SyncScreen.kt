package io.github.meldgrove.todo

import android.content.Intent
import android.graphics.Bitmap
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.annotation.StringRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import java.io.IOException
import kotlinx.coroutines.launch

@StringRes
private fun message(problem: Problem) = when (problem) {
    Problem.ADDRESS -> R.string.problem_address
    Problem.INSECURE -> R.string.problem_insecure
    Problem.LINK -> R.string.problem_link
    Problem.UNREACHABLE -> R.string.problem_unreachable
    Problem.NOT_A_HUB -> R.string.problem_not_a_hub
    Problem.BAD_KEY -> R.string.problem_bad_key
    Problem.NO_SETUP_KEY -> R.string.problem_no_setup_key
    Problem.OTHER_LIST -> R.string.problem_other_list
    Problem.TOO_MANY -> R.string.problem_too_many
    Problem.REMOVED -> R.string.problem_removed
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SyncScreen(app: TodoApp, onBack: () -> Unit) {
    val status by app.sync.status.collectAsStateWithLifecycle()
    var busy by remember { mutableStateOf(false) }
    var problem by rememberSaveable { mutableStateOf<Int?>(null) }
    val scope = rememberCoroutineScope()

    // One request after the other, and its problem on the screen.
    fun ask(request: suspend () -> Unit) {
        if (busy) return
        busy = true
        problem = null
        scope.launch {
            try {
                request()
            } catch (e: HubException) {
                problem = message(e.problem)
            } catch (_: IOException) {
                problem = R.string.not_saved
            } finally {
                busy = false
            }
        }
    }

    Scaffold(topBar = { TopAppBar(title = { Text(stringResource(R.string.sync)) }, navigationIcon = { BackButton(onBack) }) }) { padding ->
        Column(
            Modifier.padding(padding).consumeWindowInsets(padding).imePadding().fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp),
            Arrangement.spacedBy(8.dp),
        ) {
            problem?.let { Text(stringResource(it), color = MaterialTheme.colorScheme.error) }
            if (status == SyncStatus.OFF) TurnOn(app, busy, ::ask) else TurnedOn(app, status, busy, ::ask) { problem = R.string.still_listed }
            Text(
                stringResource(R.string.version, BuildConfig.VERSION_NAME), Modifier.padding(top = 24.dp),
                color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall,
            )
        }
    }
}

@Composable
private fun Heading(@StringRes text: Int) = Text(stringResource(text), Modifier.padding(top = 16.dp), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.titleMedium)

@Composable
private fun TurnOn(app: TodoApp, busy: Boolean, ask: (suspend () -> Unit) -> Unit) {
    var link by remember { mutableStateOf("") }
    var hub by rememberSaveable { mutableStateOf("") }
    var key by remember { mutableStateOf("") }
    val resolver = LocalContext.current.contentResolver
    fun name() = Settings.Global.getString(resolver, Settings.Global.DEVICE_NAME) ?: Build.MODEL
    fun join(text: String) = ask { app.sync.join(readPairLink(text), name()) }
    val scanner = rememberLauncherForActivityResult(ScanContract()) { result -> result.contents?.let(::join) }
    val prompt = stringResource(R.string.scan_prompt)

    Text(stringResource(R.string.sync_intro), color = MaterialTheme.colorScheme.onSurfaceVariant)
    Heading(R.string.other_device)
    Button(enabled = !busy, onClick = {
        scanner.launch(ScanOptions().setCaptureActivity(ScanActivity::class.java).setDesiredBarcodeFormats(ScanOptions.QR_CODE).setPrompt(prompt).setBeepEnabled(false).setOrientationLocked(false))
    }) { Text(stringResource(R.string.scan)) }
    OutlinedTextField(link, { link = it }, Modifier.fillMaxWidth(), enabled = !busy, singleLine = true, label = { Text(stringResource(R.string.paste_link)) }, keyboardOptions = secret)
    OutlinedButton({ join(link) }, enabled = !busy && link.isNotBlank()) { Text(stringResource(R.string.join)) }

    Heading(R.string.first_device)
    Text(stringResource(R.string.hub_help), color = MaterialTheme.colorScheme.onSurfaceVariant)
    OutlinedTextField(
        hub, { hub = it }, Modifier.fillMaxWidth(), enabled = !busy, singleLine = true, label = { Text(stringResource(R.string.hub_address)) },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
    )
    OutlinedTextField(
        key, { key = it }, Modifier.fillMaxWidth(), enabled = !busy, singleLine = true, label = { Text(stringResource(R.string.setup_key)) },
        visualTransformation = PasswordVisualTransformation(), keyboardOptions = secret,
    )
    OutlinedButton({ ask { app.sync.setUp(hub, key, name()) } }, enabled = !busy && hub.isNotBlank() && key.isNotBlank()) { Text(stringResource(R.string.set_up)) }
}

// Keyboards do not learn what is typed.
private val secret = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false)

@Composable
private fun TurnedOn(app: TodoApp, status: SyncStatus, busy: Boolean, ask: (suspend () -> Unit) -> Unit, onStillListed: () -> Unit) {
    var link by remember { mutableStateOf<String?>(null) }
    var devices by remember { mutableStateOf(emptyList<HubDevice>()) }
    var removing by remember { mutableStateOf<HubDevice?>(null) }
    var stopping by rememberSaveable { mutableStateOf(false) }
    val online = status == SyncStatus.ONLINE || status == SyncStatus.SYNCED
    val context = LocalContext.current
    val config = app.sync.config

    LaunchedEffect(online) { if (online && config != null) ask { devices = config.devices() } }

    Text(
        stringResource(
            when (status) {
                SyncStatus.SYNCED -> R.string.status_synced
                SyncStatus.ONLINE -> R.string.status_sending
                SyncStatus.CONNECTING -> R.string.status_connecting
                SyncStatus.OUTDATED -> R.string.status_outdated
                SyncStatus.REFUSED -> R.string.status_refused
                else -> R.string.status_offline
            },
        ),
    )
    if (online && config != null) {
        val shown = link
        if (shown == null) {
            Button(enabled = !busy, onClick = { ask { link = config.newLink() } }) { Text(stringResource(R.string.add_device)) }
        } else {
            Text(stringResource(R.string.pair_help), color = MaterialTheme.colorScheme.onSurfaceVariant)
            val code = remember(shown) { qrCode(shown).asImageBitmap() }
            Image(code, stringResource(R.string.pair_code), Modifier.size(260.dp), filterQuality = FilterQuality.None)
            OutlinedButton(onClick = {
                context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, shown), null))
            }) { Text(stringResource(R.string.share_link)) }
        }
        if (devices.isNotEmpty()) Heading(R.string.devices)
        for (device in devices) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(if (device.current) stringResource(R.string.this_device, device.name) else device.name, Modifier.weight(1f).padding(vertical = 12.dp))
                if (!device.current) TextButton({ removing = device }, enabled = !busy) { Text(stringResource(R.string.remove)) }
            }
        }
    }
    OutlinedButton({ stopping = true }, Modifier.padding(top = 16.dp), enabled = !busy) { Text(stringResource(R.string.stop_syncing)) }

    removing?.let { device ->
        Confirm(stringResource(R.string.remove_title, device.name), stringResource(R.string.remove_text), R.string.remove, onClose = { removing = null }) {
            ask {
                config?.removeDevice(device.id)
                devices = config?.devices().orEmpty()
            }
        }
    }
    if (stopping) Confirm(stringResource(R.string.stop_title), stringResource(R.string.stop_text), R.string.stop_syncing, onClose = { stopping = false }) {
        ask { if (!app.sync.leave()) onStillListed() }
    }
}

/** Dark on white in every theme: scanners expect that. */
private fun qrCode(text: String): Bitmap {
    val code = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, mapOf(EncodeHintType.MARGIN to 3))
    val pixels = IntArray(code.width * code.height) { if (code[it % code.width, it / code.width]) 0xFF000000.toInt() else 0xFFFFFFFF.toInt() }
    return Bitmap.createBitmap(pixels, code.width, code.height, Bitmap.Config.ARGB_8888)
}
