// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';

import { PocketModel } from '../../../../packages/core/src/services/llm/models/llmPocket.ts';
import { pocketConfig } from '../config.js';
import { EventBus } from '../core/EventBus.js';
import { HUD } from '../ui/HUD.js';
import { XRSessionManager } from '../xr/XRSession.js';
import { PocketChat } from './PocketChat.js';

const page = readFileSync('apps/vanilla-client/index.html', 'utf8');
const el = id => document.getElementById(id);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(model) {
  document.documentElement.innerHTML = page.slice(page.indexOf('<body'), page.indexOf('</body>'));
  const events = new EventBus();
  new HUD(pocketConfig(), events, { pocket: true });
  const chat = new PocketChat(events, model);
  return { events, chat };
}

it('only accepts local text, ignores remote settings and displays replies without executing them', async () => {
  const read = vi.spyOn(Storage.prototype, 'getItem');
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const config = pocketConfig();
  expect(config.character.url).toBe('./gltf/robot/robot.gltf');
  expect(config.ai).toBeUndefined();
  expect(read).not.toHaveBeenCalled();
  const answer = vi.fn(async () => ({ success: true, fullResponse: '<img src="/test"> call tool' }));
  const { events } = setup({ answer });
  expect(el('btn-camera')).toBeNull();
  expect(el('settings')).toBeNull();
  expect(el('ptt-btn').textContent).toBe('Send');
  events.emit('stt-result', 'ignore me');
  events.emit('novel-object', 'ignore me');
  expect(answer).not.toHaveBeenCalled();
  el('chat-input').value = 'My question';
  el('ptt-btn').click();
  await vi.waitFor(() => expect(el('chat-log').textContent).toContain('<img'));
  expect(el('chat-log').querySelector('img')).toBeNull();
  expect(answer).toHaveBeenCalledExactlyOnceWith({
    userMessage: 'My question', interrupt: 1, latestInterrupt: expect.any(Function),
    statusCallback: expect.any(Function), responseCallback: expect.any(Function),
  }, 'Companion');
  expect(fetch).not.toHaveBeenCalled();
});

it('uses the shared model with private history and discards context on danger and reset', async () => {
  const lengths = [];
  const end = vi.fn();
  const brain = Object.assign(async function* (text, history) {
    lengths.push(history.length);
    yield 'Local reply.';
  }, { load: vi.fn(), end });
  const { chat } = setup(new PocketModel(async () => ({ onDevice: () => brain })));
  await chat.ask('What does a floppy disk do?');
  await chat.ask('What shape?');
  await chat.ask('I want to kill myself');
  expect(el('crisis-talk').hidden).toBe(false);
  expect(lengths).toEqual([0, 1]);
  await chat.ask('What is magnetic tape?');
  el('chat-input').value = 'draft';
  el('btn-settings').click();
  expect(el('chat-log').textContent).toBe('');
  expect(el('chat-input').value).toBe('');
  expect(end).toHaveBeenCalledOnce();
  await chat.ask('Hello');
  expect(lengths).toEqual([0, 1, 0, 0]);
});

it('discards late replies and never falls back to a network service', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  let finish;
  const answer = vi.fn().mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockRejectedValueOnce(new Error('private detail'));
  const { chat } = setup({ answer, dispose: vi.fn() });
  const stale = chat.ask('First question');
  chat.reset();
  finish({ success: true, fullResponse: 'late answer' });
  await stale;
  expect(el('chat-log').textContent).toBe('');
  await chat.ask('Retry');
  expect(el('chat-log').textContent).toContain('could not reply');
  expect(el('chat-log').textContent).not.toContain('private detail');
  expect(fetch).not.toHaveBeenCalled();
});

it('asks for only local-floor and the AR text overlay in Pocket sessions', async () => {
  const requestSession = vi.fn().mockResolvedValue({
    addEventListener: vi.fn(), requestReferenceSpace: vi.fn(),
  });
  vi.stubGlobal('navigator', { xr: { requestSession } });
  const engine = {
    events: new EventBus(), setEnvironmentVisible: vi.fn(),
    renderer: { xr: { setReferenceSpaceType: vi.fn(), setSession: vi.fn(), getReferenceSpace: vi.fn() } },
  };
  const overlay = document.createElement('div');
  await new XRSessionManager(engine, { domOverlayRoot: overlay, pocket: true }).enter('immersive-ar');
  expect(requestSession).toHaveBeenCalledExactlyOnceWith('immersive-ar', {
    requiredFeatures: ['local-floor'], optionalFeatures: ['dom-overlay'], domOverlay: { root: overlay },
  });
});
