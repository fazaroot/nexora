package com.fazax.nexora

import android.app.Activity
import androidx.fragment.app.FragmentActivity
import java.lang.ref.WeakReference

object ActivityRegistry {
    @Volatile
    private var activityRef: WeakReference<Activity>? = null

    @JvmStatic
    fun register(activity: Activity) {
        activityRef = WeakReference(activity)
    }

    @JvmStatic
    fun unregister(activity: Activity) {
        if (activityRef?.get() === activity) {
            activityRef = null
        }
    }

    @JvmStatic
    fun current(): Activity? {
        val activity = activityRef?.get() ?: return null
        return if (activity.isFinishing || activity.isDestroyed) null else activity
    }

    @JvmStatic
    fun currentFragmentActivity(): FragmentActivity? = current() as? FragmentActivity
}
