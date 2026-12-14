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
    'capacitor-health': '8.4.0', sharp: '0.35.6',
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
patch('android/app/src/main/res/values/strings.xml', '</resources>',
  '    <string name="privacy_policy_url">file:///android_asset/public/privacy.html</string>\n</resources>');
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
