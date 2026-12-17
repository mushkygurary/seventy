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
const BERRY = '#A3154F';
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
<body style="font:16px/1.5 system-ui,sans-serif;margin:24px;color:#3b0a1d;background:#FFF3F5">
<h1 style="font-size:22px;color:#7d0e3c">Seventy and your data</h1>
<p>Everything you log in Seventy stays on this phone. It only leaves it if you send it yourself, for example with Ask Claude about my week or a meal photo.</p>
<p>When you scan a barcode, only the barcode number is sent to Open Food Facts to look up the food.</p>
</body></html>`);

// 2. Capacitor project with the notifications plugin
write('package.json', JSON.stringify({
  name: 'seventy-android', private: true,
  dependencies: {
    '@capacitor/core': '8.7.1', '@capacitor/cli': '8.7.1', '@capacitor/android': '8.7.1',
    '@capacitor/local-notifications': '8.3.1', '@capacitor/share': '8.0.3', '@capacitor/filesystem': '8.1.6',
    '@capacitor-mlkit/barcode-scanning': '8.2.2', sharp: '0.35.6',
  },
}, null, 2));
write('capacitor.config.json', JSON.stringify({ appId: 'com.mushky.seventy', appName: 'Seventy', webDir: 'www' }, null, 2));
run('npm install --no-audit --no-fund');
run('npx cap add android');

// 3. Android settings
const M = 'android/app/src/main/AndroidManifest.xml';
patch(M, 'xmlns:android="http://schemas.android.com/apk/res/android"',
  'xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools"');
patch(M, '<uses-permission android:name="android.permission.INTERNET" />', `<uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.VIBRATE" />`);

patch('android/variables.gradle', 'minSdkVersion = 24', 'minSdkVersion = 26');

// Home screen widget and the reminder icon
patch(M, `<category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>`, `<category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <meta-data android:name="android.app.shortcuts" android:resource="@xml/shortcuts" />`);
patch(M, '</application>', `
        <meta-data android:name="com.google.mlkit.vision.DEPENDENCIES" android:value="barcode_ui" />
        <receiver android:name=".SeventyWidget" android:exported="false" android:label="Seventy">
            <intent-filter><action android:name="android.appwidget.action.APPWIDGET_UPDATE" /></intent-filter>
            <meta-data android:name="android.appwidget.provider" android:resource="@xml/seventy_widget_info" />
        </receiver>
    </application>`);
const JAVA = 'android/app/src/main/java/com/mushky/seventy';
const mk = (f, txt) => { fs.mkdirSync(path.dirname(path.join(B, f)), { recursive: true }); write(f, txt); };
mk(`${JAVA}/MainActivity.java`, `package com.mushky.seventy;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    // Set by a home screen shortcut or the widget's water button: log, water or weight
    static volatile String pendingAction = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SeventyWidgetPlugin.class);
        super.onCreate(savedInstanceState);
        takeAction(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        takeAction(intent);
    }

    private static void takeAction(Intent intent) {
        if (intent == null) return;
        Uri u = intent.getData();
        if (u != null && "seventy".equals(u.getScheme())) pendingAction = u.getHost();
    }
}
`);
mk(`${JAVA}/SeventyWidgetPlugin.java`, `package com.mushky.seventy;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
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

    @PluginMethod
    public void takeAction(PluginCall call) {
        JSObject r = new JSObject();
        String a = MainActivity.pendingAction;
        MainActivity.pendingAction = null;
        r.put("action", a == null ? "" : a);
        call.resolve(r);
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
        Intent w = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse("seventy://water"), ctx, MainActivity.class);
        w.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        v.setOnClickPendingIntent(R.id.w_water, PendingIntent.getActivity(ctx, 1, w, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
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
        android:text="2,000" android:textSize="30sp" android:textStyle="bold" android:textColor="#FFFFFF" />
    <TextView android:id="@+id/w_left_lbl" android:layout_width="wrap_content" android:layout_height="wrap_content"
        android:text="calories left" android:textSize="13sp" android:textColor="#FFE3EC" />
    <ProgressBar android:id="@+id/w_bar" style="?android:attr/progressBarStyleHorizontal"
        android:layout_width="match_parent" android:layout_height="8dp" android:layout_marginTop="10dp"
        android:max="100" android:progress="0" android:progressTint="#FFB596" android:progressBackgroundTint="#FFFFFF" />
    <TextView android:id="@+id/w_steps" android:layout_width="wrap_content" android:layout_height="wrap_content"
        android:layout_marginTop="6dp" android:text="0 / 10,000 steps" android:textSize="12sp" android:textColor="#FFE3EC" />
    <TextView android:id="@+id/w_water" android:layout_width="wrap_content" android:layout_height="wrap_content"
        android:layout_marginTop="8dp" android:paddingLeft="12dp" android:paddingRight="12dp" android:paddingTop="5dp" android:paddingBottom="5dp"
        android:background="@drawable/seventy_widget_btn" android:text="+ Water" android:textSize="13sp" android:textStyle="bold" android:textColor="#5A0B2B" />
</LinearLayout>
`);
mk('android/app/src/main/res/drawable/seventy_widget_bg.xml', `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#A3154F" />
    <corners android:radius="22dp" />
</shape>
`);
mk('android/app/src/main/res/drawable/seventy_widget_btn.xml', `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#FFB596" />
    <corners android:radius="99dp" />
</shape>
`);
// Press and hold the app icon: Log food, Add water, Weigh in
const sc = (id, label, d) => `    <shortcut android:shortcutId="${id}" android:enabled="true" android:icon="@drawable/sc_${id}"
        android:shortcutShortLabel="@string/sc_${id}" android:shortcutLongLabel="@string/sc_${id}">
        <intent android:action="android.intent.action.VIEW" android:data="seventy://${id}"
            android:targetPackage="com.mushky.seventy" android:targetClass="com.mushky.seventy.MainActivity" />
    </shortcut>`;
mk('android/app/src/main/res/xml/shortcuts.xml', `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
${sc('log')}
${sc('water')}
${sc('weight')}
</shortcuts>
`);
const scIcon = (id, bg, path) => mk(`android/app/src/main/res/drawable/sc_${id}.xml`, `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="48dp" android:height="48dp"
    android:viewportWidth="48" android:viewportHeight="48">
    <path android:fillColor="${bg}" android:pathData="M24,0A24,24 0 1,0 24,48A24,24 0 1,0 24,0Z" />
    <path android:fillColor="#FFFFFFFF" android:pathData="${path}" />
</vector>
`);
scIcon('log', '#D61F69', 'M22,13h4v9h9v4h-9v9h-4v-9h-9v-4h9z');
scIcon('water', '#E4668F', 'M24,11C24,11 15,21 15,27a9,9 0 0,0 18,0C33,21 24,11 24,11z');
scIcon('weight', '#A3154F', 'M14,15h20a3,3 0 0,1 3,3v15a3,3 0 0,1 -3,3h-20a3,3 0 0,1 -3,-3v-15a3,3 0 0,1 3,-3zM24,19a6,6 0 0,0 -6,6h3a3,3 0 0,1 6,0h3a6,6 0 0,0 -6,-6z');
mk('android/app/src/main/res/drawable/ic_stat_seventy.xml', `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp"
    android:viewportWidth="24" android:viewportHeight="24">
    <path android:strokeColor="#FFFFFFFF" android:strokeWidth="2.5" android:strokeLineCap="round" android:strokeLineJoin="round"
        android:pathData="M3.2,7.4H7.7L5.1,16.6" />
    <path android:strokeColor="#FFFFFFFF" android:strokeWidth="2.5"
        android:pathData="M16.1,7.4A4.6,4.6 0 1,0 16.1,16.6A4.6,4.6 0 1,0 16.1,7.4Z" />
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
  '    <string name="privacy_policy_url">file:///android_asset/public/privacy.html</string>\n    <string name="widget_desc">Calories left and steps today</string>\n    <string name="sc_log">Log food</string>\n    <string name="sc_water">Add water</string>\n    <string name="sc_weight">Weigh in</string>\n</resources>');
patch('android/app/src/main/res/values/ic_launcher_background.xml', '#FFFFFF', BERRY);
patch('android/app/src/main/res/values/styles.xml', '<item name="android:background">@drawable/splash</item>',
  `<item name="android:background">@drawable/splash</item>\n        <item name="windowSplashScreenBackground">${BERRY}</item>`);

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

// 4. Seventy icon and a berry start screen
const sharp = createRequire(path.join(B, 'package.json'))('sharp');
const icon = path.join(ROOT, 'icon-512.png');
const sized = async (s) => sharp(icon).resize(s, s).png().toBuffer();
async function onBerry(f, w, h, part) {
  const s = Math.round(Math.min(w, h) * part);
  await sharp({ create: { width: w, height: h, channels: 4, background: BERRY } })
    .composite([{ input: await sized(s), gravity: 'center' }]).png().toFile(f);
}
for (const dir of fs.readdirSync(RES)) {
  for (const name of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png', 'splash.png']) {
    const f = path.join(RES, dir, name);
    if (!fs.existsSync(f)) continue;
    const { width: w, height: h } = await sharp(f).metadata();
    if (name === 'ic_launcher_foreground.png') await onBerry(f, w, h, 0.8);
    else if (name === 'splash.png') await onBerry(f, w, h, 0.35);
    else fs.writeFileSync(f, await sized(w));
  }
}

// 5. Copy the web app and plugin into the Android project
run('npx cap sync android');
console.log('Android project ready.');
