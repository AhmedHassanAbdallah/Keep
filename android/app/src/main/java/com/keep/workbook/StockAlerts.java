package com.keep.workbook;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.DecimalFormat;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.TimeUnit;

/**
 * Low-stock notifications. Both the open app (through the JS bridge) and the background
 * check report what is low; this class remembers what was already announced so each item
 * is announced once each time it drops to its minimum.
 */
final class StockAlerts {
    static final String PREFS = "stock";
    static final String CHANNEL = "stock-low";
    static final String WORK = "stock-watch";

    private StockAlerts() { }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Saves what the background check needs, or stops it when {@code json} is empty. */
    static void configureWatch(Context c, String json) {
        SharedPreferences p = prefs(c);
        WorkManager wm = WorkManager.getInstance(c);
        if (json == null || json.isEmpty()) {
            p.edit().remove("config").remove("lastCheck").remove("notified").apply();
            wm.cancelUniqueWork(WORK);
            return;
        }
        String old = p.getString("config", "");
        String oldWid = "";
        try { oldWid = old.isEmpty() ? "" : new JSONObject(old).optString("wid"); } catch (Exception ignored) { }
        SharedPreferences.Editor e = p.edit().putString("config", json);
        try {
            if (!new JSONObject(json).optString("wid").equals(oldWid)) e.remove("lastCheck").remove("notified");
        } catch (Exception ignored) { }
        e.apply();
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(StockWorker.class, 15, TimeUnit.MINUTES)
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build();
        wm.enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, req);
    }

    /** The full list of items that are low right now (from the open app). */
    static void reportAll(Context c, String json) {
        try {
            JSONArray arr = new JSONArray(json);
            Set<String> notified = new HashSet<>(prefs(c).getStringSet("notified", new HashSet<>()));
            Set<String> now = new HashSet<>();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject it = arr.getJSONObject(i);
                String id = it.getString("id");
                now.add(id);
                if (!notified.contains(id)) {
                    post(c, id, it.optString("name"), it.optDouble("qty", 0), it.optDouble("min", 0), it.optString("unit"));
                }
            }
            prefs(c).edit().putStringSet("notified", now).apply();
        } catch (Exception ignored) { }
    }

    /** One changed item seen by the background check. */
    static void reportOne(Context c, Set<String> notified, String id, String name, double qty, double min, String unit) {
        boolean low = qty <= min || qty <= 0;
        if (low && !notified.contains(id)) {
            post(c, id, name, qty, min, unit);
            notified.add(id);
        } else if (!low) {
            notified.remove(id);
        }
    }

    static String fmt(double v) {
        return new DecimalFormat("0.###").format(v);
    }

    static void post(Context c, String id, String name, double qty, double min, String unit) {
        if (Build.VERSION.SDK_INT >= 33
                && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "نقص الخامات", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("لما خامة في المخزن توصل للحد الأدنى");
            nm.createNotificationChannel(ch);
        }
        String u = unit == null || unit.isEmpty() ? "" : " " + unit;
        String title = name + (qty <= 0 ? " خلصت" : " قربت تخلص");
        String text = "الباقي " + fmt(qty) + u + " — الحد الأدنى " + fmt(min) + u;

        Intent open = new Intent(c, MainActivity.class)
                .putExtra("open", "stock")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, 7, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL) : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_stat_stock)
                .setColor(0xFFA07C3B)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setAutoCancel(true)
                .setContentIntent(pi)
                .setGroup("stock-low");
        if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        try {
            nm.notify(id.hashCode(), b.build());
        } catch (SecurityException ignored) { }
    }
}
