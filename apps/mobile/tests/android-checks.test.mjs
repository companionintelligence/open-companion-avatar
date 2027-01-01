import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('../android/app/', import.meta.url));
const gradle = await readFile(path.join(app, 'build.gradle'), 'utf8');
const ci = await readFile(new URL('../../../.github/workflows/native-build.yml', import.meta.url), 'utf8');

test('the Android tests are for this app, not for the template that it came from, and CI builds them', async () => {
  const namespace = gradle.match(/namespace = "([^"]+)"/)[1];
  const files = (await readdir(path.join(app, 'src'), { recursive: true })).filter((file) => file.endsWith('.java'));
  assert.ok(files.some((file) => file.startsWith('androidTest')), 'there is no test for a device');
  for (const file of files) {
    const source = await readFile(path.join(app, 'src', file), 'utf8');
    assert.match(source, new RegExp(`^package ${namespace.replaceAll('.', '\\.')};`), file);
  }
  assert.match(ci, /\.\/gradlew assembleDebug .*:app:assembleDebugAndroidTest/);
});

test('CI runs Android lint, and an attribute that is newer than the oldest Android says so', async () => {
  assert.match(ci, /\.\/gradlew assembleDebug .*:app:lintRelease/);
  const styles = await readFile(path.join(app, 'src/main/res/values/styles.xml'), 'utf8');
  const items = styles.match(/<item name="android:windowLightNavigationBar"[^>]*>/g);
  assert.equal(items.length, 2);
  for (const item of items) assert.match(item, /tools:targetApi="27"/);
});

test('a release build without a key says that it is unsigned', () => {
  const [, start, reason] = gradle.match(/gradle\.taskGraph\.whenReady \{ graph ->\s*([\s\S]*?)logger\.warn\('([^']*)'\)/) ?? [];
  assert.match(start ?? '', /if \(releaseSigning \|\| [^\n]*'packageRelease', 'packageReleaseBundle'[^\n]*\) return/);
  assert.match(reason, /the release build stays unsigned\.$/);
});
