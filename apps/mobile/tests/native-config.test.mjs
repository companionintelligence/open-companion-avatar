import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const config = await readFile(path.join(here, '../capacitor.config.ts'), 'utf8');
const gradle = await readFile(path.join(here, '../android/app/build.gradle'), 'utf8');
const pkg = JSON.parse(await readFile(path.join(here, '../package.json'), 'utf8'));
const manifest = await readFile(path.join(here, '../android/app/src/main/AndroidManifest.xml'), 'utf8');
const infoPlist = await readFile(path.join(here, '../ios/App/App/Info.plist'), 'utf8');
const strings = await readFile(path.join(here, '../android/app/src/main/res/values/strings.xml'), 'utf8');

test('the phone apps are named Companion Avatar on the home screen and in their permission prompts', () => {
  assert.match(infoPlist, /<key>CFBundleDisplayName<\/key>\s*<string>Companion Avatar<\/string>/);
  for (const name of ['app_name', 'title_activity_main']) {
    assert.match(strings, new RegExp(`<string name="${name}">Companion Avatar</string>`));
  }
  const reasons = [...infoPlist.matchAll(/<key>NS\w+UsageDescription<\/key>\s*<string>([^<]*)<\/string>/g)];
  assert.equal(reasons.length, 4);
  for (const [, reason] of reasons) assert.match(reason, /^Companion Avatar /);
});

test('iOS says why it uses the microphone and speech recognition', () => {
  // WKWebView refuses speech input without both, and App Review rejects an empty reason.
  for (const key of ['NSMicrophoneUsageDescription', 'NSSpeechRecognitionUsageDescription']) {
    const reason = infoPlist.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`))?.[1];
    assert.ok(reason && reason.trim().length > 0, `Info.plist has no ${key}`);
  }
});

test('iOS says why it uses the camera, which it offers for a video or a photo of oneself', async () => {
  // iOS puts Take Photo or Video on a file field that takes them, and ends an app that opens the camera without a reason.
  const studio = path.join(here, '../../web/src/studio');
  assert.match(await readFile(path.join(studio, 'CreateYourself.tsx'), 'utf8'), /accept="video\//);
  assert.match(await readFile(path.join(studio, 'Workshop.tsx'), 'utf8'), /'photo' \? '\.jpg,/);
  const reason = infoPlist.match(/<key>NSCameraUsageDescription<\/key>\s*<string>([^<]*)<\/string>/)?.[1];
  assert.ok(reason && reason.trim().length > 0, 'Info.plist has no NSCameraUsageDescription');
});

test('iOS says why it reaches a server on the local network', () => {
  // A person's own server is often on their network. iOS asks before the app reaches it, with this reason.
  const reason = infoPlist.match(/<key>NSLocalNetworkUsageDescription<\/key>\s*<string>([^<]*)<\/string>/)?.[1];
  assert.ok(reason && reason.trim().length > 0, 'Info.plist has no NSLocalNetworkUsageDescription');
});

test('the iOS launch screen shows the app mark on the app background colour', async () => {
  const ios = path.join(here, '../ios/App/App');
  const storyboard = await readFile(path.join(ios, 'Base.lproj/LaunchScreen.storyboard'), 'utf8');
  const html = await readFile(path.join(here, '../../web/index.html'), 'utf8');
  const theme = html.match(/<meta name="theme-color" content="(#[0-9a-f]{6})"/i)?.[1];

  // Launch screen, web view and page share one colour, so a cold start does not flash.
  const rgb = storyboard.match(/key="backgroundColor" red="([\d.]+)" green="([\d.]+)" blue="([\d.]+)"/);
  const hex = (value) => Math.round(Number(value) * 255).toString(16).padStart(2, '0');
  assert.equal(`#${rgb.slice(1).map(hex).join('')}`, theme);
  assert.equal(config.match(/ios:\s*\{[^}]*backgroundColor:\s*'(#[0-9a-f]{6})'/is)?.[1], theme);

  assert.match(storyboard, /image="LaunchMark"/);
  const set = path.join(ios, 'Assets.xcassets/LaunchMark.imageset');
  const { images } = JSON.parse(await readFile(path.join(set, 'Contents.json'), 'utf8'));
  assert.equal(images.length, 3);
  for (const { filename } of images) await access(path.join(set, filename));
});

test('the Android launch theme, web view and page share one colour', async () => {
  const html = await readFile(path.join(here, '../../web/index.html'), 'utf8');
  const theme = html.match(/<meta name="theme-color" content="(#[0-9a-f]{6})"/i)?.[1];
  const colors = await readFile(path.join(here, '../android/app/src/main/res/values/colors.xml'), 'utf8');
  assert.equal(colors.match(/<color name="ci_navy">(#[0-9a-f]{6})<\/color>/i)?.[1], theme);
  // A web view is white until its page paints, unless the config names a colour.
  assert.equal(config.match(/android:\s*\{[^}]*backgroundColor:\s*'(#[0-9a-f]{6})'/is)?.[1], theme);
});

test('Companion Avatar mobile config embeds the app and does not load the hosted site', () => {
  assert.match(config, /appId:\s*'com\.companionintelligence\.avatar'/);
  assert.match(config, /appName:\s*'Companion Avatar'/);
  assert.match(config, /webDir:\s*'\.\.\/web\/dist'/);
  assert.doesNotMatch(config, /server:\s*\{[^}]*url:/s);
});

test('Capacitor is new enough to keep a page in a frame away from the native functions', async () => {
  // GHSA-7h4g-wwcm-g79w, fixed in 8.7.0.
  const versions = ['@capacitor/android', '@capacitor/core', '@capacitor/ios'].map((name) => pkg.dependencies[name]);
  assert.deepEqual(new Set([...versions, pkg.devDependencies['@capacitor/cli']]), new Set([versions[0]]));
  const [major, minor] = versions[0].split('.').map(Number);
  assert.ok(major > 8 || (major === 8 && minor >= 7), `Capacitor ${versions[0]} is older than 8.7`);
  // The web app inside brings the other half of it, from packages/core.
  const lock = await readFile(path.join(here, '../../../pnpm-lock.yaml'), 'utf8');
  assert.deepEqual([...new Set(lock.match(/@capacitor\/core@[\d.]+/g))], [`@capacitor/core@${versions[0]}`]);
  // Xcode takes the framework from these two files, and Gradle from the third.
  const swift = await readFile(path.join(here, '../ios/App/CapApp-SPM/Package.swift'), 'utf8');
  assert.equal(swift.match(/capacitor-swift-pm\.git", exact: "([^"]+)"/)?.[1], versions[0]);
  const resolved = JSON.parse(
    await readFile(path.join(here, '../ios/App/App.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved'), 'utf8')
  );
  assert.equal(resolved.pins.find((pin) => pin.identity === 'capacitor-swift-pm').state.version, versions[0]);
  const settings = await readFile(path.join(here, '../android/capacitor.settings.gradle'), 'utf8');
  assert.ok(settings.includes(`@capacitor+android@${versions[0]}_`), 'capacitor.settings.gradle names another version');
});

test('the device test is built outside the folder that a sync copies into the apps', async () => {
  const bench = await readFile(path.join(here, '../../web/vite.bench.config.ts'), 'utf8');
  const outDir = bench.match(/outDir:\s*'([^']+)'/)?.[1];
  assert.ok(outDir && !/^dist(\/|$)/.test(outDir), `vite.bench.config.ts writes ${outDir}`);
});

test('Android versionName is the app version and versionCode is a whole number', () => {
  // Android installs an update only over a lower versionCode; the release workflow checks the tag
  // against versionName.
  assert.equal(gradle.match(/versionName\s+"([^"]+)"/)?.[1], pkg.version);
  assert.match(gradle, /versionCode\s+[1-9]\d*\s*\n/);
});

test('Android panels can use a pointing device without a physical touchscreen', () => {
  const features = [...manifest.matchAll(/<uses-feature\b[^>]*>/g)].map(([element]) => element);
  const touchscreen = features.filter((feature) => feature.includes('android:name="android.hardware.touchscreen"'));
  assert.equal(touchscreen.length, 1);
  assert.match(touchscreen[0], /android:required="false"/);
  assert.doesNotMatch(manifest, /android:screenOrientation="(?:portrait|landscape)"/);
  assert.doesNotMatch(manifest, /android:resizeableActivity="false"/);
});

test('Android does not back up the app data to Google, or copy it to a new phone', async () => {
  // The WebView's storage holds the chat settings and the endpoint the user picked.
  const application = manifest.match(/<application\b[^>]*>/s)?.[0] ?? '';
  assert.match(application, /android:allowBackup="false"/);
  assert.match(application, /android:fullBackupContent="false"/);
  // From Android 12 on a transfer from phone to phone does not ask allowBackup, only these rules. A place
  // that they do not name is copied.
  assert.match(application, /android:dataExtractionRules="@xml\/data_extraction_rules"/);
  const rules = await readFile(path.join(here, '../android/app/src/main/res/xml/data_extraction_rules.xml'), 'utf8');
  assert.doesNotMatch(rules, /<include\b/);
  for (const way of ['cloud-backup', 'device-transfer']) {
    const left = rules.match(new RegExp(`<${way}>([^]*?)</${way}>`))?.[1] ?? '';
    const places = [...left.matchAll(/<exclude domain="(\w+)" path="\." \/>/g)].map((match) => match[1]);
    const own = ['root', 'file', 'database', 'sharedpref'];
    assert.deepEqual(places.sort(), [...own, 'external', ...own.map((place) => `device_${place}`)].sort(), way);
  }
});

test('the Android app carries the third-party notices', () => {
  // Written into android/app/src/main/assets/licenses, which Gradle packs into the APK's assets.
  assert.match(pkg.scripts.notices, /third-party-notices\.mjs --parts web,assets,android --gradle android --out android\/app\/src\/main\/assets\/licenses$/);
});

test('Android release signing comes from the environment and applies only when complete', () => {
  for (const name of ['KEYSTORE_PATH', 'KEYSTORE_PASSWORD', 'KEY_ALIAS', 'KEY_PASSWORD']) {
    assert.ok(gradle.includes(`, '${name}')`), `build.gradle does not read ${name}`);
  }
  assert.match(gradle, /def releaseSigning = releaseStoreFile && releaseStorePassword && releaseKeyAlias && releaseKeyPassword/);
  assert.match(gradle, /if \(releaseSigning\) \{\s*signingConfig signingConfigs\.release/);
  assert.doesNotMatch(gradle, /debuggable\s+true/);
});

test('the iOS privacy manifest declares what the Companion account sign-in collects', async () => {
  // The CI Portal keeps the device's sign-in on the person's account and sends the app their name
  // and email, so the store's App Privacy answers and this manifest list all three, linked.
  const privacy = await readFile(path.join(here, '../ios/App/App/PrivacyInfo.xcprivacy'), 'utf8');
  assert.match(privacy, /<key>NSPrivacyTracking<\/key>\s*<false\/>/);
  for (const type of ['Name', 'EmailAddress', 'UserID']) {
    const entry = new RegExp(
      `<string>NSPrivacyCollectedDataType${type}</string>\\s*` +
        '<key>NSPrivacyCollectedDataTypeLinked</key>\\s*<true/>\\s*' +
        '<key>NSPrivacyCollectedDataTypeTracking</key>\\s*<false/>'
    );
    assert.match(privacy, entry, `PrivacyInfo.xcprivacy does not declare ${type} as linked and not tracking`);
  }
});
