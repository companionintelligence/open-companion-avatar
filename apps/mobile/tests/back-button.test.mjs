import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (file) => readFile(path.join(here, file), 'utf8');
const java = '../android/app/src/main/java/com/companionintelligence/avatar';

// What Back does on the page is tested in packages/core/src/utils/useBack.dom.test.tsx and apps/web/src/androidBack*.
test('Android hands Back to the page while something is open on it, and else leaves the app itself', async () => {
  const plugin = await read(`${java}/BackButtonPlugin.java`);
  const page = await read('../../../packages/core/src/utils/useBack.ts');

  // The page and the app name the plugin, its method, the option and the event alike. A wrong name fails silently.
  const name = page.match(/registerPlugin<\w+>\('(\w+)'\)/)[1];
  assert.ok(plugin.includes(`@CapacitorPlugin(name = "${name}")`), name);
  assert.match(page, /\.setOpen\(\{ open \}\)/);
  assert.match(plugin, /@PluginMethod\s+public void setOpen\(PluginCall call\)/);
  assert.match(plugin, /call\.getBoolean\("open"\)/);
  assert.match(page, /\.addListener\('back',/);
  assert.match(plugin, /notifyListeners\("back",/);

  // Capacitor only knows the plugins that are registered before its activity starts.
  assert.match(await read(`${java}/MainActivity.java`), /registerPlugin\(BackButtonPlugin\.class\);\s*super\.onCreate\(/);

  // Android 13 and later show the home screen behind the gesture only if no callback is on.
  assert.match(plugin, /new OnBackPressedCallback\(false\)/);
  assert.match(plugin, /void removeAllListeners\(\) \{\s*super\.removeAllListeners\(\);\s*back\.setEnabled\(false\);/);
});
