package org.timonier.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

private val Light = lightColorScheme(
    primary = Color(0xFF17325C), onPrimary = Color.White,
    primaryContainer = Color(0xFFDCE6F7), onPrimaryContainer = Color(0xFF10233F),
    secondary = Color(0xFF8A5300), onSecondary = Color.White,
    secondaryContainer = Color(0xFFFFE2B8), onSecondaryContainer = Color(0xFF3B2300),
    background = Color(0xFFF7F4ED), onBackground = Color(0xFF172033),
    surface = Color(0xFFF7F4ED), onSurface = Color(0xFF172033),
    surfaceVariant = Color(0xFFE9E5DB), onSurfaceVariant = Color(0xFF505869),
    surfaceContainerLowest = Color.White, surfaceContainerLow = Color.White, surfaceContainer = Color(0xFFFFFDF8),
    surfaceContainerHigh = Color(0xFFF0ECE3), surfaceContainerHighest = Color(0xFFE9E5DB),
    outline = Color(0xFF7C8292), outlineVariant = Color(0xFFD8D3C7),
    error = Color(0xFFB3321F), onError = Color.White, errorContainer = Color(0xFFFFDAD3), onErrorContainer = Color(0xFF410800),
)

private val Dark = darkColorScheme(
    primary = Color(0xFFFFB454), onPrimary = Color(0xFF2B1A00),
    primaryContainer = Color(0xFF273A5A), onPrimaryContainer = Color(0xFFDCE6F7),
    secondary = Color(0xFFFFB454), onSecondary = Color(0xFF2B1A00),
    secondaryContainer = Color(0xFF50370F), onSecondaryContainer = Color(0xFFFFE2B8),
    background = Color(0xFF101A2B), onBackground = Color(0xFFF1ECE2),
    surface = Color(0xFF101A2B), onSurface = Color(0xFFF1ECE2),
    surfaceVariant = Color(0xFF26324A), onSurfaceVariant = Color(0xFFB4BDCD),
    surfaceContainerLowest = Color(0xFF0B1320), surfaceContainerLow = Color(0xFF18243A), surfaceContainer = Color(0xFF1A273E),
    surfaceContainerHigh = Color(0xFF202E48), surfaceContainerHighest = Color(0xFF26324A),
    outline = Color(0xFF8490A5), outlineVariant = Color(0xFF34425C),
    error = Color(0xFFFF9B89), onError = Color(0xFF4A0C00), errorContainer = Color(0xFF6E2013), onErrorContainer = Color(0xFFFFDAD3),
)

@Composable
fun TimonierTheme(content: @Composable () -> Unit) = MaterialTheme(
    colorScheme = if (isSystemInDarkTheme()) Dark else Light,
    shapes = Shapes(small = RoundedCornerShape(10.dp), medium = RoundedCornerShape(16.dp), large = RoundedCornerShape(22.dp)),
    content = content,
)
