import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const java = new URL('../android/app/src/main/java/com/companionintelligence/avatar/', import.meta.url);
const read = (file) => readFile(new URL(file, java), 'utf8');

test('Android installs its microphone handler after the bridge has created the WebView', async () => {
  const activity = await read('MainActivity.java');
  assert.match(activity, /super\.onCreate\(state\);[^}]*\.setWebChromeClient\(new OneQuestionChromeClient\(bridge\)\);/);
  assert.equal(activity.match(/super\.onCreate\(/g)?.length, 1);
  for (const plugin of ['PocketNative', 'PocketEars', 'PocketMic']) {
    assert.ok(activity.split('super.onCreate')[0].includes('registerPlugin(' + plugin + '.class)'));
  }
  const handler = await read('OneQuestionChromeClient.java');
  assert.match(handler, /extends BridgeWebChromeClient/);
  assert.match(handler, /onPermissionRequestCanceled[^}]*requests\.cancel\(request\)/);
  assert.match(handler, /onPageStarted[^}]*requests\.navigated\(\)/);
  assert.doesNotMatch(handler, /super\.onPermissionRequest\(/);
  assert.match(handler, /approved && allowed\(request\) &&\s*bridge.getContext\(\).checkSelfPermission\(Manifest.permission.RECORD_AUDIO\)/);
  assert.deepEqual(handler.match(/request\.grant\([^;]+;/g), ['request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });']);
});
