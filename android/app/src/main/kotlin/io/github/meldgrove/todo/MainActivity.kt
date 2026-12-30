package io.github.meldgrove.todo

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge

class MainActivity : ComponentActivity() {
    private val app get() = application as TodoApp

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent { TodoTheme { Screens(app) } }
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
