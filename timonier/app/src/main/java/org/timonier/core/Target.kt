package org.timonier.core

/** One thing on screen the model can refer to by number. Bounds are in target pixels. */
data class UiElement(
    val index: Int,
    val role: String,
    val label: String,
    val left: Int, val top: Int, val right: Int, val bottom: Int,
    val interactive: Boolean,
    val editable: Boolean = false,
    val password: Boolean = false,
    val state: String = "",
) {
    val centerX get() = (left + right) / 2
    val centerY get() = (top + bottom) / 2
    val area get() = (right - left).toLong() * (bottom - top)
    fun contains(x: Int, y: Int) = x in left..right && y in top..bottom
    fun describe() = buildString {
        append('[').append(index).append("] ").append(role)
        if (!interactive) append(" (texte)")
        append(" \"").append(label.take(160)).append('"')
        if (password) append(" (mot de passe)")
        if (state.isNotEmpty()) append(" ").append(state)
    }
}

data class Observation(
    val context: String,
    val width: Int,
    val height: Int,
    val elements: List<UiElement>,
    val jpeg: ByteArray?,
    val note: String = "",
) {
    fun element(index: Int?) = elements.firstOrNull { it.index == index }

    /** The element an action lands on, whether the model gave a number or coordinates. */
    fun hit(action: Action): UiElement? = element(action.element) ?: point(action)?.let { (x, y) ->
        elements.filter { it.contains(x, y) }.let { found ->
            found.filter { it.interactive }.minByOrNull { it.area } ?: found.minByOrNull { it.area }
        }
    }

    /** Model coordinates are normalised to 0..1000 so they do not depend on image scaling. */
    fun point(action: Action): Pair<Int, Int>? {
        element(action.element)?.let { return it.centerX to it.centerY }
        val x = action.x ?: return null
        val y = action.y ?: return null
        return (x * (width - 1) / 1000).toInt() to (y * (height - 1) / 1000).toInt()
    }

    fun digest() = (if (note.isEmpty()) "" else "$note\n") + elements.joinToString("\n") { it.describe() }
}

data class Action(
    val name: String,
    val element: Int? = null,
    val x: Double? = null,
    val y: Double? = null,
    val text: String = "",
    val submit: Boolean = false,
    val reason: String = "",
)

class TargetUnavailable(message: String) : Exception(message)

/** The machine being controlled. Plays the part of NOCA's computer and browser services. */
interface Target {
    val kind: TargetKind
    /** Called when a run starts or resumes. */
    suspend fun begin() {}
    suspend fun observe(withImage: Boolean = true): Observation
    /** Performs the action and returns a short factual outcome for the model. */
    suspend fun perform(action: Action, seen: Observation): String
}
