package org.timonier.core

/** Decides what needs a human. Nothing here trusts what the model says about its own action. */
object Policy {
    enum class Verdict { ALLOW, ASK, ASK_SENSITIVE }

    private val readOnly = setOf("wait")
    private val navigation = setOf("scroll", "press_key", "open_app", "open_url")

    private val sensitiveWords = Regex(
        "(?<![\\p{L}])(" + listOf(
            "payer", "paiement", "acheter", "commander", "commande", "achat", "virement", "virer", "souscrire", "s'abonner", "réserver",
            "supprimer", "effacer", "désinstaller", "réinitialiser", "vider",
            "envoyer", "publier", "partager", "répondre", "appeler", "transférer",
            "autoriser", "accorder", "installer", "désactiver", "signer",
            "pay", "buy", "purchase", "checkout", "order", "subscribe", "transfer", "book", "donate",
            "delete", "remove", "erase", "uninstall", "reset",
            "send", "post", "publish", "share", "reply", "call",
            "allow", "grant", "install", "disable", "sign", "authorize", "confirm", "confirmer",
        ).joinToString("|") + ")(?![\\p{L}])",
        RegexOption.IGNORE_CASE,
    )

    fun sensitive(action: Action, seen: Observation): String? {
        val hit = seen.hit(action)
        return when {
            action.name == "type_text" && hit?.password == true -> "Saisie dans un champ de mot de passe"
            action.name in setOf("tap", "long_press") && hit != null && sensitiveWords.containsMatchIn(hit.label) -> "Bouton sensible"
            // Enter can press the form's main button, so it is judged by the buttons around it.
            (action.text == "enter" && action.name == "press_key" || action.submit) &&
                seen.elements.any { it.interactive && !it.editable && it.role != "link" && sensitiveWords.containsMatchIn(it.label) } -> "Validation d'un écran sensible"
            else -> null
        }
    }

    fun decide(action: Action, seen: Observation, autonomy: Autonomy): Verdict = when {
        action.name in readOnly -> Verdict.ALLOW
        sensitive(action, seen) != null -> Verdict.ASK_SENSITIVE
        autonomy == Autonomy.PREAPPROVED -> Verdict.ALLOW
        // Enter can submit a form, so it is not navigation.
        autonomy == Autonomy.ASK_CHANGES && action.name in navigation && action.text != "enter" -> Verdict.ALLOW
        else -> Verdict.ASK
    }

    /** An approval covers the screen it was given for: same app or page, same thing under the finger. */
    fun stillValid(action: Action, before: Observation, now: Observation): Boolean {
        if (action.name in setOf("open_app", "open_url", "press_key") && action.text != "enter") return true
        if (before.context != now.context) return false
        val old = before.hit(action) ?: return true
        val (x, y) = before.point(action) ?: return true
        val same = now.elements.filter { it.role == old.role && it.label == old.label && it.password == old.password }
        return same.any { it.contains(x, y) }
    }

    /** Plain-language description shown to the person, built from the screen and not from the model. */
    fun describe(action: Action, seen: Observation): String {
        val hit = seen.hit(action)
        val where = when {
            hit != null && hit.label.isNotBlank() -> "« ${hit.label.take(80)} »"
            hit != null -> "un élément sans nom (${hit.role})"
            action.x != null && action.y != null -> "le point ${action.x.toInt()}, ${action.y.toInt()}"
            else -> "l'élément actif"
        }
        return when (action.name) {
            "tap" -> "Toucher $where"
            "long_press" -> "Appui long sur $where"
            "type_text" -> "Écrire « ${action.text.take(300)} » dans $where" + if (action.submit) ", puis valider" else ""
            "select_option" -> "Choisir « ${action.text} » dans $where"
            "scroll" -> "Faire défiler vers ${mapOf("up" to "le haut", "down" to "le bas", "left" to "la gauche", "right" to "la droite")[action.text]}"
            "press_key" -> when (action.text) {
                "back" -> "Revenir en arrière"; "home" -> "Aller à l'accueil"; "recents" -> "Afficher les apps récentes"; else -> "Appuyer sur Entrée"
            }
            "open_app" -> "Ouvrir l'application « ${action.text} »"
            "open_url" -> "Ouvrir ${action.text}"
            "wait" -> "Attendre ${action.text} s"
            else -> action.name
        }.replace("« ", "«\u00A0").replace(" »", "\u00A0»") // keeps the marks with the words
    }
}
