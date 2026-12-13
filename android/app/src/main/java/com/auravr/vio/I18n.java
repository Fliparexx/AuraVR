package com.auravr.vio;

import android.content.Context;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/** The native screens and the bundled viewer use the same offline catalogs. */
final class I18n {
    private static final Pattern SPACE = Pattern.compile("\\s+");
    private static volatile Map<String,String> messages = Collections.emptyMap();
    private static String language = "es";
    static Map<String,String> languages = Collections.singletonMap("es", "Español");

    private static Map<String,String> read(Context app, String file) throws Exception {
        try (InputStream input = app.getAssets().open("viewer/i18n/" + file + ".json")) {
            ByteArrayOutputStream data = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int count; (count = input.read(buffer)) != -1;) data.write(buffer, 0, count);
            JSONObject json = new JSONObject(data.toString("UTF-8"));
            Map<String,String> entries = new LinkedHashMap<>();
            for (java.util.Iterator<String> it = json.keys(); it.hasNext();) {
                String key = it.next();
                entries.put(key, json.getString(key));
            }
            return Collections.unmodifiableMap(entries);
        }
    }

    static String resolve(Locale locale) {
        String base = locale.getLanguage();
        if ("zh".equals(base)) {
            boolean traditional = "Hant".equals(locale.getScript()) ||
                (locale.getScript().isEmpty() && locale.getCountry().matches("HK|TW|MO"));
            return traditional ? "zh-Hant" : "zh-Hans";
        }
        if ("pt".equals(base)) return "pt-BR";
        return languages.containsKey(base) ? base : "en";
    }

    static void init(Context app) {
        try {
            languages = read(app, "languages");
            String saved = app.getSharedPreferences("ui", 0).getString("language", "");
            load(app, languages.containsKey(saved) ? saved : resolve(Locale.getDefault()));
        } catch (Exception e) {
            android.util.Log.w("AuraVR", "Language catalog unavailable", e);
        }
    }

    private static void load(Context app, String code) throws Exception {
        messages = read(app, code);
        language = code;
    }

    static boolean select(Context app, String code) {
        if (!languages.containsKey(code) || code.equals(language)) return false;
        try {
            load(app, code);
            app.getSharedPreferences("ui", 0).edit().putString("language", code).apply();
            return true;
        } catch (Exception e) {
            android.util.Log.w("AuraVR", "Could not switch language", e);
            return false;
        }
    }

    static String language() { return language; }

    static String t(String source) {
        String trimmed = source.trim();
        String translated = messages.get(trimmed);
        if (translated == null) translated = messages.get(SPACE.matcher(trimmed).replaceAll(" "));
        if (translated == null) return source;
        if (trimmed.length() == source.length()) return translated;
        int start = source.indexOf(trimmed);
        return source.substring(0, start) + translated + source.substring(start + trimmed.length());
    }

    static void translateLabels(View view) {
        if (view instanceof TextView) {
            TextView label = (TextView)view;
            label.setText(t(label.getText().toString()));
        } else if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup)view;
            for (int i = 0; i < group.getChildCount(); i++) translateLabels(group.getChildAt(i));
        }
    }
}
