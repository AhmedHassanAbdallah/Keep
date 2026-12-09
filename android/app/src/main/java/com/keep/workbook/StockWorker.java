package com.keep.workbook;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;

/**
 * Background check (about every 15 minutes, when online): asks Firestore which items changed
 * since the last check and announces the ones that dropped to their minimum. Uses the signed-in
 * user's own refresh token, so Firestore's security rules apply exactly as in the app.
 */
public class StockWorker extends Worker {

    public StockWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        SharedPreferences p = StockAlerts.prefs(c);
        String raw = p.getString("config", "");
        if (raw.isEmpty()) return Result.success();
        try {
            JSONObject cfg = new JSONObject(raw);
            String apiKey = cfg.getString("apiKey");
            String project = cfg.getString("projectId");
            String wid = cfg.getString("wid");

            // 1. Fresh ID token from the stored refresh token.
            JSONObject tok = new JSONObject(post(
                    "https://securetoken.googleapis.com/v1/token?key=" + URLEncoder.encode(apiKey, "UTF-8"),
                    "application/x-www-form-urlencoded",
                    "grant_type=refresh_token&refresh_token=" + URLEncoder.encode(cfg.getString("refreshToken"), "UTF-8"),
                    null));
            String idToken = tok.getString("id_token");
            String newRefresh = tok.optString("refresh_token", "");
            if (!newRefresh.isEmpty() && !newRefresh.equals(cfg.getString("refreshToken"))) {
                cfg.put("refreshToken", newRefresh);
                p.edit().putString("config", cfg.toString()).apply();
            }

            // 2. Items changed since the last check (all of them the first time).
            String last = p.getString("lastCheck", "");
            JSONObject sq = new JSONObject().put("from", new JSONArray().put(new JSONObject().put("collectionId", "items")));
            if (!last.isEmpty()) {
                sq.put("where", new JSONObject().put("fieldFilter", new JSONObject()
                        .put("field", new JSONObject().put("fieldPath", "updatedAt"))
                        .put("op", "GREATER_THAN")
                        .put("value", new JSONObject().put("timestampValue", last))));
            }
            String url = "https://firestore.googleapis.com/v1/projects/" + project
                    + "/databases/(default)/documents/workshops/" + wid + ":runQuery";
            JSONArray rows = new JSONArray(post(url, "application/json",
                    new JSONObject().put("structuredQuery", sq).toString(), idToken));

            Set<String> notified = new HashSet<>(p.getStringSet("notified", new HashSet<>()));
            String readTime = "";
            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.getJSONObject(i);
                if (readTime.isEmpty()) readTime = row.optString("readTime", "");
                JSONObject doc = row.optJSONObject("document");
                if (doc == null) continue;
                String name = doc.getString("name");
                String id = name.substring(name.lastIndexOf('/') + 1);
                JSONObject f = doc.optJSONObject("fields");
                if (f == null) continue;
                StockAlerts.reportOne(c, notified, id, str(f, "name"), num(f, "qty"), num(f, "min"), str(f, "unit"));
            }
            SharedPreferences.Editor e = p.edit().putStringSet("notified", notified);
            if (!readTime.isEmpty()) e.putString("lastCheck", readTime);
            e.apply();
            return Result.success();
        } catch (HttpError e) {
            // Signed out or removed from the workshop: stop checking.
            if (e.code == 400 || e.code == 401 || e.code == 403) {
                StockAlerts.configureWatch(c, "");
                return Result.success();
            }
            return Result.retry();
        } catch (Exception e) {
            return Result.retry();
        }
    }

    private static String str(JSONObject fields, String key) {
        JSONObject v = fields.optJSONObject(key);
        return v == null ? "" : v.optString("stringValue", "");
    }

    private static double num(JSONObject fields, String key) {
        JSONObject v = fields.optJSONObject(key);
        if (v == null) return 0;
        if (v.has("integerValue")) return Double.parseDouble(v.optString("integerValue", "0"));
        return v.optDouble("doubleValue", 0);
    }

    static final class HttpError extends IOException {
        final int code;
        HttpError(int code) { super("HTTP " + code); this.code = code; }
    }

    private static String post(String url, String type, String body, String bearer) throws IOException {
        HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
        con.setConnectTimeout(20000);
        con.setReadTimeout(30000);
        con.setRequestMethod("POST");
        con.setDoOutput(true);
        con.setRequestProperty("Content-Type", type);
        if (bearer != null) con.setRequestProperty("Authorization", "Bearer " + bearer);
        try (OutputStream out = con.getOutputStream()) {
            out.write(body.getBytes(StandardCharsets.UTF_8));
        }
        int code = con.getResponseCode();
        if (code >= 300) {
            con.disconnect();
            throw new HttpError(code);
        }
        try (InputStream in = con.getInputStream()) {
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            int n;
            while ((n = in.read(b)) > 0) buf.write(b, 0, n);
            return buf.toString("UTF-8");
        } finally {
            con.disconnect();
        }
    }
}
