package io.github.meldgrove.todo

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge

class MainActivity : ComponentActivity() {
    private val app get() = application as TodoApp

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        // Opened from the recent apps, Android may hand over the text shared last once more.
        if (savedInstanceState == null && intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) take(intent)
        setContent { TodoTheme { Screens(app) } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        take(intent)
    }

    /** Shared text becomes the title of a new task, or its notes when it has a title already or is long. */
    private fun take(intent: Intent) {
        if (intent.action != Intent.ACTION_SEND) return
        val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        val title = intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)?.toString()?.trim().orEmpty().ifEmpty { text.lineSequence().first().take(200) }
        if (title.isNotEmpty()) app.shared.value = noTask.copy(text = cleanTitle(title), description = if (text == title) "" else cleanDescription(text))
    }

    override fun onStart() {
        super.onStart()
        app.opened()
    }

    override fun onStop() {
        super.onStop()
        app.closed()
    }
}
