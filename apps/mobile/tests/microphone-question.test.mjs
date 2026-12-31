import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const java = new URL('../android/app/src/main/java/com/companionintelligence/avatar/', import.meta.url);
const read = (file) => readFile(new URL(file, java), 'utf8');

// What it does is tested on a device, in MicrophoneQuestionTest.java. CI only builds that test.
test('Android asks for the microphone through the class that answers each request once', async () => {
  // Capacitor sets its own when it makes the web view, so ours has to come after that.
  assert.match(
    await read('MainActivity.java'),
    /super\.onCreate\(savedInstanceState\);[^}]*\.setWebChromeClient\(new OneQuestionChromeClient\(bridge\)\);/
  );
  const client = await read('OneQuestionChromeClient.java');
  assert.match(client, /class OneQuestionChromeClient extends BridgeWebChromeClient/);
  // Capacitor must never see a request of the web view itself: it answers some of them twice, and others not at all.
  assert.deepEqual(client.match(/super\.onPermissionRequest\([^;]*;/g), ['super.onPermissionRequest(new Question(asked));']);
});
