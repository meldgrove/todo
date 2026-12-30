package io.github.meldgrove.todo

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.sp

private val light = lightColorScheme(
    primary = Color(0xFF145D52), onPrimary = Color.White,
    primaryContainer = Color(0xFFD5EBE5), onPrimaryContainer = Color(0xFF0B3B34),
    secondary = Color(0xFF145D52), onSecondary = Color.White,
    secondaryContainer = Color(0xFFD5EBE5), onSecondaryContainer = Color(0xFF0B3B34),
    background = Color.White, onBackground = Color(0xFF141716),
    surface = Color.White, onSurface = Color(0xFF141716), onSurfaceVariant = Color(0xFF5F6764), error = Color(0xFFB3352A),
    surfaceContainerLow = Color(0xFFFAFAFA), surfaceContainer = Color(0xFFF5F5F5), surfaceContainerHigh = Color(0xFFF0F0F0), surfaceContainerHighest = Color(0xFFE9E9E9),
    inverseSurface = Color(0xFF1F2624), inverseOnSurface = Color(0xFFF1F5F4), inversePrimary = Color(0xFF7CC9B8),
    outline = Color(0xFF8A8A8A), outlineVariant = Color(0xFFE0E0E0),
)

private val dark = darkColorScheme(
    primary = Color(0xFF7CC9B8), onPrimary = Color(0xFF0A0A0A),
    primaryContainer = Color(0xFF1D4A42), onPrimaryContainer = Color(0xFFD5EBE5),
    secondary = Color(0xFF7CC9B8), onSecondary = Color(0xFF0A0A0A),
    secondaryContainer = Color(0xFF1D4A42), onSecondaryContainer = Color(0xFFD5EBE5),
    background = Color(0xFF0F1211), onBackground = Color(0xFFEEF2F0),
    surface = Color(0xFF0F1211), onSurface = Color(0xFFEEF2F0), onSurfaceVariant = Color(0xFF9AA5A1), error = Color(0xFFF0958B),
    surfaceContainerLow = Color(0xFF121212), surfaceContainer = Color(0xFF171717), surfaceContainerHigh = Color(0xFF202020), surfaceContainerHighest = Color(0xFF262626),
    inverseSurface = Color(0xFFE6ECEA), inverseOnSurface = Color(0xFF141716), inversePrimary = Color(0xFF145D52),
    outline = Color(0xFF7A7A7A), outlineVariant = Color(0xFF333333),
)

/** Without the wide spacing of Material, and small text a bit larger. */
private val type = Typography().run {
    copy(
        titleMedium = titleMedium.copy(letterSpacing = 0.sp), titleSmall = titleSmall.copy(letterSpacing = 0.sp, fontSize = 15.sp),
        bodyLarge = bodyLarge.copy(letterSpacing = 0.sp), bodyMedium = bodyMedium.copy(letterSpacing = 0.sp, fontSize = 15.sp, lineHeight = 21.sp),
        bodySmall = bodySmall.copy(letterSpacing = 0.sp, fontSize = 13.sp, lineHeight = 18.sp),
    )
}

/** Each list has its colour, and the sidebar lies a step behind the list. */
class Palette(val side: Color, val card: Color, val soft: Color, val faint: Color, val blue: Color, val sand: Color, val teal: Color, val red: Color)

private val lightPalette = Palette(
    side = Color(0xFFEDF3F1), card = Color.White, soft = Color(0xFFF1F5F4), faint = Color(0xFFA3AAA7),
    blue = Color(0xFF2F67A8), sand = Color(0xFF96691C), teal = Color(0xFF2C8577), red = Color(0xFFB3352A),
)
private val darkPalette = Palette(
    side = Color(0xFF181F1D), card = Color(0xFF1B2220), soft = Color(0xFF222A28), faint = Color(0xFF66706C),
    blue = Color(0xFF8BB8EC), sand = Color(0xFFDCB268), teal = Color(0xFF5FB3A3), red = Color(0xFFF0958B),
)

val LocalPalette = staticCompositionLocalOf { lightPalette }

@Composable
fun TodoTheme(content: @Composable () -> Unit) {
    val night = isSystemInDarkTheme()
    CompositionLocalProvider(LocalPalette provides if (night) darkPalette else lightPalette) {
        MaterialTheme(colorScheme = if (night) dark else light, typography = type) {
            // Without a Surface around it all, text and icons would be black, also at night.
            CompositionLocalProvider(LocalContentColor provides MaterialTheme.colorScheme.onSurface, content = content)
        }
    }
}
