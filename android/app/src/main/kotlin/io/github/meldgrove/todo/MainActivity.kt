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
        if (savedInstanceState == null) take(intent)
        setContent { TodoTheme { Screens(app) } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        take(intent)
    }

    /** Shared text becomes the title of a new task, or its notes when it has a title already or is long. */
    private fun take(intent: Intent) {
        if (intent.action != Intent.ACTION_SEND) return
        val text = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim().orEmpty()
        val title = intent.getStringExtra(Intent.EXTRA_SUBJECT)?.trim().orEmpty().ifEmpty { text.lineSequence().first().take(200) }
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
