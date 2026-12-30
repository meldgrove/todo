package io.github.meldgrove.todo

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp

private class RepeatUnit(val name: Int, val every: Int, val after: Int)

private val units = mapOf(
    'd' to RepeatUnit(R.string.days, R.plurals.every_days, R.plurals.after_days),
    'w' to RepeatUnit(R.string.weeks, R.plurals.every_weeks, R.plurals.after_weeks),
    'm' to RepeatUnit(R.string.months, R.plurals.every_months, R.plurals.after_months),
    'y' to RepeatUnit(R.string.years, R.plurals.every_years, R.plurals.after_years),
)

/** "every 2 weeks", or "2 weeks after it is done". */
@Composable
fun repeatLabel(repeat: Repeat): String {
    val unit = units.getValue(repeat.unit)
    return pluralStringResource(if (repeat.afterDone) unit.after else unit.every, repeat.every, repeat.every)
}

@Composable
fun RepeatButton(repeat: String?, enabled: Boolean = true, onPick: (Repeat?) -> Unit) {
    val now = repeat?.let(Repeat::parse)
    var open by rememberSaveable { mutableStateOf(false) }
    OutlinedButton(onClick = { open = true }, enabled = enabled) {
        SmallIcon(R.drawable.ic_repeat)
        Spacer(Modifier.width(8.dp))
        Text(now?.let { repeatLabel(it) } ?: stringResource(R.string.repeat))
    }
    if (open) RepeatDialog(now, onClose = { open = false }) {
        open = false
        // The same again keeps the day of the month.
        if (it != now?.copy(day = null)) onPick(it)
    }
}

@Composable
private fun RepeatDialog(now: Repeat?, onClose: () -> Unit, onPick: (Repeat?) -> Unit) {
    var every by rememberSaveable { mutableStateOf("${now?.every ?: 1}") }
    var unit by rememberSaveable { mutableStateOf(now?.unit ?: 'w') }
    var afterDone by rememberSaveable { mutableStateOf(now?.afterDone == true) }
    val chosen = Repeat.parse("$every$unit")?.copy(afterDone = afterDone)
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(chosen?.let { repeatLabel(it) } ?: stringResource(R.string.repeat)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    every, { text -> if (text.length <= 3 && text.all { it in '0'..'9' }) every = text }, Modifier.fillMaxWidth(),
                    label = { Text(stringResource(R.string.repeat_every)) }, singleLine = true, isError = chosen == null,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                )
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    units.forEach { (key, of) -> FilterChip(unit == key, { unit = key }, { Text(stringResource(of.name)) }) }
                }
                Row(
                    Modifier.fillMaxWidth().toggleable(afterDone, role = Role.Switch) { afterDone = it },
                    Arrangement.SpaceBetween, Alignment.CenterVertically,
                ) {
                    Text(stringResource(R.string.repeat_after), Modifier.weight(1f))
                    Switch(afterDone, null)
                }
            }
        },
        confirmButton = { TextButton({ onPick(chosen) }, enabled = chosen != null) { Text(stringResource(R.string.ok)) } },
        dismissButton = {
            if (now != null) TextButton({ onPick(null) }) { Text(stringResource(R.string.repeat_never)) }
            TextButton(onClose) { Text(stringResource(R.string.cancel)) }
        },
    )
}
