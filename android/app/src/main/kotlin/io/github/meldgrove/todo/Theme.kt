package io.github.meldgrove.todo

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val light = lightColorScheme(
    primary = Color(0xFF145D52), onPrimary = Color.White,
    primaryContainer = Color(0xFFD5EBE5), onPrimaryContainer = Color(0xFF0B3B34),
    secondary = Color(0xFF145D52), onSecondary = Color.White,
    secondaryContainer = Color(0xFFD5EBE5), onSecondaryContainer = Color(0xFF0B3B34),
    background = Color.White, onBackground = Color(0xFF0A0A0A),
    surface = Color.White, onSurface = Color(0xFF0A0A0A), onSurfaceVariant = Color(0xFF5E5E5E),
    surfaceContainerLow = Color(0xFFFAFAFA), surfaceContainer = Color(0xFFF5F5F5), surfaceContainerHigh = Color(0xFFF0F0F0), surfaceContainerHighest = Color(0xFFE9E9E9),
    outline = Color(0xFF8A8A8A), outlineVariant = Color(0xFFE0E0E0),
)

private val dark = darkColorScheme(
    primary = Color(0xFF7CC9B8), onPrimary = Color(0xFF0A0A0A),
    primaryContainer = Color(0xFF1D4A42), onPrimaryContainer = Color(0xFFD5EBE5),
    secondary = Color(0xFF7CC9B8), onSecondary = Color(0xFF0A0A0A),
    secondaryContainer = Color(0xFF1D4A42), onSecondaryContainer = Color(0xFFD5EBE5),
    background = Color(0xFF0A0A0A), onBackground = Color(0xFFFAFAFA),
    surface = Color(0xFF0A0A0A), onSurface = Color(0xFFFAFAFA), onSurfaceVariant = Color(0xFFA1A1A1),
    surfaceContainerLow = Color(0xFF121212), surfaceContainer = Color(0xFF171717), surfaceContainerHigh = Color(0xFF202020), surfaceContainerHighest = Color(0xFF262626),
    outline = Color(0xFF7A7A7A), outlineVariant = Color(0xFF333333),
)

@Composable
fun TodoTheme(content: @Composable () -> Unit) =
    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) dark else light, content = content)
