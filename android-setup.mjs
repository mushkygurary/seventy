// Seventy Android app: builds the Android project around index.html.
// GitHub Actions runs this file (see .github/workflows/android.yml). You never need to run it yourself.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ROOT = process.cwd();
const B = path.join(ROOT, 'build-android');
const WWW = path.join(B, 'www');
const RES = path.join(B, 'android/app/src/main/res');
const MAUVE = '#947481';
const run = (cmd) => execSync(cmd, { cwd: B, stdio: 'inherit' });
const read = (f) => fs.readFileSync(path.join(B, f), 'utf8');
const write = (f, s) => fs.writeFileSync(path.join(B, f), s);
function patch(f, from, to) {
  const s = read(f);
  if (!s.includes(from)) throw new Error(`Could not find the expected text in ${f}: ${from}`);
  write(f, s.replace(from, to));
}

// 1. The web app, unchanged
fs.rmSync(B, { recursive: true, force: true });
fs.mkdirSync(WWW, { recursive: true });
for (const f of ['index.html', 'manifest.json', 'icon-192.png', 'icon-512.png']) fs.copyFileSync(path.join(ROOT, f), path.join(WWW, f));
fs.writeFileSync(path.join(WWW, 'privacy.html'), `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Seventy privacy</title></head>
<body style="font:16px/1.5 system-ui,sans-serif;margin:24px;color:#4a3a42;background:#fbf1ee">
<h1 style="font-size:22px;color:#6B4F5E">Seventy and your steps</h1>
<p>Seventy reads one thing from Health Connect: your daily step count. It shows it on the Today screen.</p>
<p>Your steps stay on this phone. They only leave it if you send them yourself, for example with Ask Claude about my week.</p>
<p>You can turn this off any time in Health Connect.</p>
</body></html>`);

// 2. Capacitor project with the Health Connect plugin
write('package.json', JSON.stringify({
  name: 'seventy-android', private: true,
  dependencies: {
    '@capacitor/core': '8.7.1', '@capacitor/cli': '8.7.1', '@capacitor/android': '8.7.1',
    'capacitor-health': '8.4.0', '@capacitor/local-notifications': '8.3.1', sharp: '0.35.6',
  },
}, null, 2));
write('capacitor.config.json', JSON.stringify({ appId: 'com.mushky.seventy', appName: 'Seventy', webDir: 'www' }, null, 2));
run('npm install --no-audit --no-fund');
run('npx cap add android');

// 3. Android settings
const M = 'android/app/src/main/AndroidManifest.xml';
patch(M, 'xmlns:android="http://schemas.android.com/apk/res/android"',
  'xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools"');
patch(M, '</application>', `
        <!-- Health Connect: the privacy note shown from the permission screen -->
        <activity android:name="com.fit_up.health.capacitor.PermissionsRationaleActivity" android:exported="true">
            <intent-filter><action android:name="androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE" /></intent-filter>
        </activity>
        <activity-alias android:name="ViewPermissionUsageActivity" android:exported="true"
            android:targetActivity="com.fit_up.health.capacitor.PermissionsRationaleActivity"
            android:permission="android.permission.START_VIEW_PERMISSION_USAGE">
            <intent-filter>
                <action android:name="android.intent.action.VIEW_PERMISSION_USAGE" />
                <category android:name="android.intent.category.HEALTH_PERMISSIONS" />
            </intent-filter>
        </activity-alias>
    </application>`);
const other = ['READ_EXERCISE', 'READ_DISTANCE', 'READ_ACTIVE_CALORIES_BURNED', 'READ_TOTAL_CALORIES_BURNED', 'READ_FLOORS_CLIMBED',
  'READ_HEART_RATE', 'READ_EXERCISE_ROUTE', 'READ_WEIGHT', 'READ_HEIGHT', 'READ_BODY_FAT', 'READ_LEAN_BODY_MASS', 'READ_NUTRITION'];
patch(M, '<uses-permission android:name="android.permission.INTERNET" />', `<uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.VIBRATE" />
    <!-- Steps only. The plugin's other health permissions are removed. -->
    <uses-permission android:name="android.permission.health.READ_STEPS" />
${other.map((p) => `    <uses-permission android:name="android.permission.health.${p}" tools:node="remove" />`).join('\n')}
    <queries><package android:name="com.google.android.apps.healthdata" /></queries>`);

patch('android/variables.gradle', 'minSdkVersion = 24', 'minSdkVersion = 26');

// Home screen widget and the reminder icon
patch(M, '</application>', `
        <receiver android:name=".SeventyWidget" android:exported="false" android:label="Seventy">
            <intent-filter><action android:name="android.appwidget.action.APPWIDGET_UPDATE" /></intent-filter>
            <meta-data android:name="android.appwidget.provider" android:resource="@xml/seventy_widget_info" />
        </receiver>
    </application>`);
const JAVA = 'android/app/src/main/java/com/mushky/seventy';
const mk = (f, txt) => { fs.mkdirSync(path.dirname(path.join(B, f)), { recursive: true }); write(f, txt); };
mk(`${JAVA}/MainActivity.java`, `package com.mushky.seventy;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SeventyWidgetPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
`);
mk(`${JAVA}/SeventyWidgetPlugin.java`, `package com.mushky.seventy;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SeventyWidget")
public class SeventyWidgetPlugin extends Plugin {
    @PluginMethod
    public void update(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences.Editor e = ctx.getSharedPreferences(SeventyWidget.PREFS, Context.MODE_PRIVATE).edit();
        e.putInt("left", call.getInt("left", 0));
        e.putInt("target", call.getInt("target", 2000));
        e.putInt("steps", call.getInt("steps", 0));
        e.putInt("stepGoal", call.getInt("stepGoal", 10000));
        e.putString("date", call.getString("date", ""));
        e.apply();
        SeventyWidget.updateAll(ctx);
        call.resolve();
    }
}
`);
mk(`${JAVA}/SeventyWidget.java`, `package com.mushky.seventy;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;
import java.text.NumberFormat;
import java.time.LocalDateTime;

public class SeventyWidget extends AppWidgetProvider {
    static final String PREFS = "seventy_widget";

    @Override
    public void onUpdate(Context ctx, AppWidgetManager m, int[] ids) {
        for (int id : ids) m.updateAppWidget(id, build(ctx));
    }

    static void updateAll(Context ctx) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        int[] ids = m.getAppWidgetIds(new ComponentName(ctx, SeventyWidget.class));
        for (int id : ids) m.updateAppWidget(id, build(ctx));
    }

    static RemoteViews build(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        // Seventy's day starts at 4am
        String today = LocalDateTime.now().minusHours(4).toLocalDate().toString();
        boolean fresh = today.equals(p.getString("date", ""));
        int target = p.getInt("target", 2000);
        int left = fresh ? p.getInt("left", target) : target;
        int steps = fresh ? p.getInt("steps", 0) : 0;
        int goal = Math.max(1, p.getInt("stepGoal", 10000));
        NumberFormat nf = NumberFormat.getIntegerInstance();
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.seventy_widget);
        v.setTextViewText(R.id.w_left, nf.format(Math.abs(left)));
        v.setTextViewText(R.id.w_left_lbl, left >= 0 ? "calories left" : "calories over");
        v.setTextViewText(R.id.w_steps, fresh ? nf.format(steps) + " / " + nf.format(goal) + " steps" : "Open Seventy to update");
        v.setProgressBar(R.id.w_bar, goal, Math.min(steps, goal), false);
        Intent i = new Intent(ctx, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        v.setOnClickPendingIntent(R.id.w_root, PendingIntent.getActivity(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        return v;
    }
}
`);
mk('android/app/src/main/res/layout/seventy_widget.xml', `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@+id/w_root"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:gravity="center_vertical"
    android:padding="14dp"
    android:background="@drawable/seventy_widget_bg">
    <TextView android:id="@+id/w_left" android:layout_width="wrap_content" android:layout_height="wrap_content"
        android:text="2,000" android:textSize="30sp" android:textStyle="bold" android:textColor="#4A2F3C" />
    <TextView android:id="@+id/w_left_lbl" android:layout_width="wrap_content" android:layout_height="wrap_content"
        android:text="calories left" android:textSize="13sp" android:textColor="#6B4F5E" />
    <ProgressBar android:id="@+id/w_bar" style="?android:attr/progressBarStyleHorizontal"
        android:layout_width="match_parent" android:layout_height="8dp" android:layout_marginTop="10dp"
        android:max="100" android:progress="0" android:progressTint="#947481" android:progressBackgroundTint="#FFFFFF" />
    <TextView android:id="@+id/w_steps" android:layout_width="wrap_content" android:layout_height="wrap_content"
        android:layout_marginTop="6dp" android:text="0 / 10,000 steps" android:textSize="12sp" android:textColor="#6B4F5E" />
</LinearLayout>
`);
mk('android/app/src/main/res/drawable/seventy_widget_bg.xml', `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#FFCCBB" />
    <corners android:radius="22dp" />
</shape>
`);
mk('android/app/src/main/res/drawable/ic_stat_seventy.xml', `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp"
    android:viewportWidth="24" android:viewportHeight="24">
    <path android:fillColor="#FFFFFFFF" android:fillType="evenOdd"
        android:pathData="M12,2A10,10 0 1,0 12,22A10,10 0 1,0 12,2ZM12,5A7,7 0 1,1 12,19A7,7 0 1,1 12,5Z" />
    <path android:fillColor="#FFFFFFFF" android:pathData="M12,9.5A2.5,2.5 0 1,0 12,14.5A2.5,2.5 0 1,0 12,9.5Z" />
</vector>
`);
mk('android/app/src/main/res/xml/seventy_widget_info.xml', `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:minWidth="110dp" android:minHeight="110dp"
    android:targetCellWidth="2" android:targetCellHeight="2"
    android:updatePeriodMillis="1800000"
    android:initialLayout="@layout/seventy_widget"
    android:previewLayout="@layout/seventy_widget"
    android:resizeMode="horizontal|vertical"
    android:widgetCategory="home_screen"
    android:description="@string/widget_desc" />
`);
patch('android/app/src/main/res/values/strings.xml', '</resources>',
  '    <string name="privacy_policy_url">file:///android_asset/public/privacy.html</string>\n    <string name="widget_desc">Calories left and steps today</string>\n</resources>');
patch('android/app/src/main/res/values/ic_launcher_background.xml', '#FFFFFF', MAUVE);
patch('android/app/src/main/res/values/styles.xml', '<item name="android:background">@drawable/splash</item>',
  `<item name="android:background">@drawable/splash</item>\n        <item name="windowSplashScreenBackground">${MAUVE}</item>`);

// Same signing key every build, so updates install over the old app and keep your data
const run_no = Number(process.env.GITHUB_RUN_NUMBER || 1);
const G = 'android/app/build.gradle';
patch(G, 'versionCode 1', `versionCode ${run_no}`);
patch(G, 'versionName "1.0"', `versionName "26.${run_no}"`);
patch(G, '    buildTypes {\n        release {', `    signingConfigs {
        seventy {
            storeFile file(System.getenv('SEVENTY_KEYSTORE') ?: 'missing.p12')
            storeType 'pkcs12'
            storePassword 'seventy-app-key'
            keyAlias 'seventy'
            keyPassword 'seventy-app-key'
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.seventy`);

// 4. Seventy icon and a mauve start screen
const sharp = createRequire(path.join(B, 'package.json'))('sharp');
const icon = path.join(ROOT, 'icon-512.png');
const sized = async (s) => sharp(icon).resize(s, s).png().toBuffer();
async function onMauve(f, w, h, part) {
  const s = Math.round(Math.min(w, h) * part);
  await sharp({ create: { width: w, height: h, channels: 4, background: MAUVE } })
    .composite([{ input: await sized(s), gravity: 'center' }]).png().toFile(f);
}
for (const dir of fs.readdirSync(RES)) {
  for (const name of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png', 'splash.png']) {
    const f = path.join(RES, dir, name);
    if (!fs.existsSync(f)) continue;
    const { width: w, height: h } = await sharp(f).metadata();
    if (name === 'ic_launcher_foreground.png') await onMauve(f, w, h, 0.8);
    else if (name === 'splash.png') await onMauve(f, w, h, 0.35);
    else fs.writeFileSync(f, await sized(w));
  }
}

// 5. Copy the web app and plugin into the Android project
run('npx cap sync android');
console.log('Android project ready.');
