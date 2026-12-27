package com.sumire.app

import android.app.*
import android.content.Intent

class CallService : Service() {
    override fun onBind(i: Intent?): android.os.IBinder? = null
    override fun onStartCommand(i: Intent?, f: Int, id: Int): Int {
        if (i?.action == "cortar") { MainActivity.current?.hang(); stopSelf(); return START_NOT_STICKY }
        getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel("call", "Llamada", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val cut = PendingIntent.getService(this, 1, Intent(this, CallService::class.java).setAction("cortar"), PendingIntent.FLAG_IMMUTABLE)
        startForeground(1, Notification.Builder(this, "call").setSmallIcon(R.drawable.ic_launcher_foreground).setColor(0xFF7C6BC4.toInt())
            .setContentTitle("En llamada con Sumire").setContentText("Te escucho").setContentIntent(open).setOngoing(true)
            .addAction(Notification.Action.Builder(null, "Cortar", cut).build()).build())
        return START_NOT_STICKY
    }
}
