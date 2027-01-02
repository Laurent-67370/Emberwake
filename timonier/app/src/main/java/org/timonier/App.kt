package org.timonier

import android.app.Application
import org.timonier.data.Settings

class App : Application() {
    lateinit var settings: Settings
        private set
    lateinit var runtime: Runtime
        private set

    override fun onCreate() {
        super.onCreate()
        settings = Settings(this)
        runtime = Runtime(this, settings)
    }
}
