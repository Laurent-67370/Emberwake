package org.timonier.core

import org.json.JSONArray
import org.json.JSONObject

data class Tool(val name: String, val description: String, val parameters: JSONObject)
data class ToolCall(val name: String, val args: JSONObject)
class InvalidCall(message: String) : Exception(message)

private fun obj(required: List<String>, vararg props: Pair<String, JSONObject>) = JSONObject()
    .put("type", "object")
    .put("properties", JSONObject().apply { props.forEach { put(it.first, it.second) } })
    .put("required", JSONArray(required))

private fun str(d: String) = JSONObject().put("type", "string").put("description", d)
private fun int(d: String) = JSONObject().put("type", "integer").put("description", d)
private fun num(d: String) = JSONObject().put("type", "number").put("description", d)
private fun bool(d: String) = JSONObject().put("type", "boolean").put("description", d)
private fun choice(d: String, vararg v: String) = str(d).put("enum", JSONArray(v.toList()))
private fun list(d: String, item: JSONObject) = JSONObject().put("type", "array").put("description", d).put("items", item)

object Tools {
    private val reason = "reason" to str("Why this action helps, in one short sentence in the user's language.")
    private val element = "element" to int("Number of the element in the list. Preferred over x and y.")
    private val x = "x" to num("Horizontal position from 0 (left) to 1000 (right). Only if no element fits.")
    private val y = "y" to num("Vertical position from 0 (top) to 1000 (bottom). Only if no element fits.")

    val submitPlan = Tool("submit_plan", "Submit the plan for the request.", obj(
        listOf("requirements", "steps"),
        "requirements" to list("Every separate thing the user asked for, including constraints.", str("One checkable requirement.")),
        "steps" to list("Ordered steps, as few as possible.", obj(
            listOf("title", "description"),
            "title" to str("Short title in the user's language."),
            "description" to str("What to do and how to know it is done."),
        )),
    ))

    val submitAssessment = Tool("submit_assessment", "Submit the final assessment.", obj(
        listOf("answer", "checks"),
        "answer" to str("Complete answer for the user, in the user's language."),
        "checks" to list("Exactly one entry per requirement.", obj(
            listOf("requirement", "status", "evidence", "explanation"),
            "requirement" to int("Requirement number, starting at 1."),
            "status" to choice("Outcome.", "satisfied", "unmet", "unknown"),
            "evidence" to list("Observation ids that support the status, such as obs-3.", str("Observation id.")),
            "explanation" to str("One sentence in the user's language."),
        )),
    ))

    private val finishStep = Tool("finish_step", "End the current step.", obj(
        listOf("status", "summary"),
        "status" to choice("Did the step reach its goal on screen?", "succeeded", "failed"),
        "summary" to str("What was done or found, with exact values. Include the full answer if this step produces it."),
        "facts" to list("Exact values later steps need.", str("One fact.")),
    ))
    private val askUser = Tool("ask_user", "Ask the user a question only they can answer.", obj(listOf("question"), "question" to str("The question, in the user's language.")))

    fun executor(kind: TargetKind): List<Tool> = buildList {
        add(Tool("tap", "Tap once.", obj(listOf("reason"), element, x, y, reason)))
        add(Tool("type_text", "Replace the content of a text field.", obj(listOf("text", "reason"), element, x, y,
            "text" to str("The exact text."), "submit" to bool("Press Enter afterwards."), reason)))
        add(Tool("scroll", "Scroll to reveal content in that direction.", obj(listOf("direction", "reason"), element,
            "direction" to choice("Where the content to reveal is.", "up", "down", "left", "right"), reason)))
        if (kind == TargetKind.PHONE) {
            add(Tool("long_press", "Press and hold.", obj(listOf("reason"), element, x, y, reason)))
            add(Tool("open_app", "Open an installed app by its visible name.", obj(listOf("app", "reason"), "app" to str("App name."), reason)))
            add(Tool("press_key", "Press a system key.", obj(listOf("key", "reason"), "key" to choice("Key.", "back", "home", "recents", "enter"), reason)))
        } else {
            add(Tool("select_option", "Choose an option in a dropdown.", obj(listOf("element", "option", "reason"), element, "option" to str("The option's visible text."), reason)))
            add(Tool("press_key", "Press a key.", obj(listOf("key", "reason"), "key" to choice("Key.", "back", "enter"), reason)))
        }
        add(Tool("open_url", "Open a web address.", obj(listOf("url", "reason"), "url" to str("Full https address."), reason)))
        add(Tool("wait", "Let the screen settle.", obj(listOf("seconds"), "seconds" to int("1 to 10."))))
        add(askUser)
        add(finishStep)
    }

    /** Checks arguments before anything can reach the target. */
    fun parse(call: ToolCall, seen: Observation, kind: TargetKind): Action {
        val a = call.args
        if (executor(kind).none { it.name == call.name }) throw InvalidCall("Unknown tool ${call.name}.")
        val element = if (a.has("element") && !a.isNull("element")) a.optInt("element", -1) else null
        fun coordinate(key: String): Double? {
            if (!a.has(key) || a.isNull(key)) return null
            val v = a.optDouble(key)
            if (v.isNaN() || v < 0 || v > 1000) throw InvalidCall("$key must be between 0 and 1000.")
            return v
        }
        if (element != null && seen.element(element) == null) throw InvalidCall("There is no element $element on the current screen.")
        val x = coordinate("x")
        val y = coordinate("y")
        if (call.name in setOf("tap", "long_press") && element == null && (x == null || y == null)) throw InvalidCall("Give element, or both x and y.")
        fun oneOf(key: String, vararg allowed: String) = a.optString(key).lowercase().also {
            if (it !in allowed) throw InvalidCall("$key must be one of ${allowed.joinToString()}.")
        }
        val text = when (call.name) {
            "type_text" -> if (a.has("text")) a.optString("text") else throw InvalidCall("text is missing.")
            "scroll" -> oneOf("direction", "up", "down", "left", "right")
            "press_key" -> if (kind == TargetKind.PHONE) oneOf("key", "back", "home", "recents", "enter") else oneOf("key", "back", "enter")
            "open_app" -> a.optString("app").ifBlank { throw InvalidCall("app is missing.") }
            "open_url" -> webUrl(a.optString("url"))
            "select_option" -> {
                if (element == null) throw InvalidCall("element is missing.")
                a.optString("option").ifBlank { throw InvalidCall("option is missing.") }
            }
            "wait" -> a.optInt("seconds", 2).coerceIn(1, 10).toString()
            else -> ""
        }
        return Action(call.name, element, x, y, text, a.optBoolean("submit"), a.optString("reason"))
    }

    fun webUrl(raw: String): String {
        val url = raw.trim().let { if (it.contains("://")) it else "https://$it" }
        val uri = runCatching { java.net.URI(url) }.getOrNull()
        if (uri?.scheme?.lowercase() !in setOf("http", "https") || uri?.host.isNullOrBlank()) throw InvalidCall("Only http and https addresses are allowed.")
        return url
    }
}
