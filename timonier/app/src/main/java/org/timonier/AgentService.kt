package org.timonier

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch
import org.timonier.core.Task
import org.timonier.core.TaskState

/** Keeps the run alive while other apps are in front, with a notification that can stop it. */
class AgentService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val runtime get() = (application as App).runtime
    private val manager get() = getSystemService(NotificationManager::class.java)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        manager.createNotificationChannel(NotificationChannel(PROGRESS, "Tâche en cours", NotificationManager.IMPORTANCE_LOW))
        manager.createNotificationChannel(NotificationChannel(ATTENTION, "Demandes et résultats", NotificationManager.IMPORTANCE_HIGH))
        val first = progress(null, "Démarrage…")
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, first, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(1, first)
        scope.launch {
            var last: Task? = null
            combine(runtime.running, runtime.tasks, runtime.activity) { id, tasks, activity -> tasks.firstOrNull { it.id == id } to activity }
                .distinctUntilChanged()
                .collect { (task, activity) ->
                    if (task == null) {
                        last?.let { runtime.find(it.id) }?.let(::finished)
                        stopSelf()
                    } else {
                        manager.notify(1, progress(task.id, activity.ifBlank { task.state.label }))
                        if (task.request != null && task.request.id != last?.request?.id) manager.notify(2, attention("Votre accord est demandé", task.request.text))
                        if (task.request == null && last?.request != null) manager.cancel(2)
                        last = task
                    }
                }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) intent.getStringExtra(TASK)?.let(runtime::stop)
        return START_NOT_STICKY
    }

    override fun onDestroy() { scope.cancel(); super.onDestroy() }

    private fun finished(task: Task) {
        manager.cancel(2)
        if (task.state == TaskState.STOPPED) return
        manager.notify(2, attention("Tâche ${task.state.label.lowercase()}", task.result?.answer?.takeIf { task.state == TaskState.SUCCEEDED } ?: task.message))
    }

    private fun open(): PendingIntent = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java).putExtra(SHOW_CURRENT, true),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun progress(taskId: String?, text: String): Notification = Notification.Builder(this, PROGRESS)
        .setSmallIcon(R.drawable.ic_notification).setContentTitle("Timonier travaille").setContentText(text)
        .setContentIntent(open()).setOngoing(true).setOnlyAlertOnce(true)
        .apply {
            if (taskId != null) {
                val stop = Intent(this@AgentService, AgentService::class.java).setAction(STOP).putExtra(TASK, taskId)
                addAction(Notification.Action.Builder(null, "Arrêter", PendingIntent.getService(this@AgentService, 1, stop, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).build())
            }
        }.build()

    private fun attention(title: String, text: String): Notification = Notification.Builder(this, ATTENTION)
        .setSmallIcon(R.drawable.ic_notification).setContentTitle(title).setContentText(text)
        .setStyle(Notification.BigTextStyle().bigText(text)).setContentIntent(open()).setAutoCancel(true).build()

    companion object {
        private const val PROGRESS = "progress"
        private const val ATTENTION = "attention"
        private const val STOP = "stop"
        private const val TASK = "task"
        const val SHOW_CURRENT = "showCurrent"
    }
}
