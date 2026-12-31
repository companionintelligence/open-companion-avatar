import { expect, it, vi } from 'vitest';

import { PocketChat } from '../agent/PocketChat.js';
import { Engine } from './Engine.js';

function rig() {
  const engine = new Engine({});
  const draw = vi.fn();
  engine.renderer = { render: draw, xr: { isPresenting: false } };
  const update = vi.fn();
  engine.addSystem({ update });
  const turns = [];
  const model = {
    answer: (params) => new Promise((resolve, reject) => turns.push({ ...params, resolve, reject })),
    clear: vi.fn(), dispose: vi.fn(),
  };
  const chat = new PocketChat(engine.events, model);
  const tick = (time, xrFrame) => engine._tick(time, xrFrame);
  return { engine, tick, draw, update, chat, turns };
}

it('limits only flat rendering to 5 Hz until the first current answer fragment', async () => {
  const { engine, tick, draw, update, chat, turns } = rig();
  engine.events.emit('agent-state', 'thinking');
  tick(0);
  tick(10);
  const turn = chat.ask('Question');
  turns[0].statusCallback({ color: 'ready' });
  turns[0].responseCallback({ text: ' ' });
  tick(20);
  tick(209);
  tick(210);
  tick(220);
  expect(draw).toHaveBeenCalledTimes(3);
  expect(update).toHaveBeenCalledTimes(6);
  turns[0].responseCallback({ text: 'First sentence.' });
  tick(230);
  expect(draw).toHaveBeenCalledTimes(4);
  turns[0].resolve({ success: true, fullResponse: 'Done' });
  await turn;
});

it('draws every immersive frame, including the transition into XR', async () => {
  const { engine, tick, draw, chat, turns } = rig();
  const turn = chat.ask('Question');
  tick(0);
  tick(10, {});
  engine.renderer.xr.isPresenting = true;
  tick(20);
  tick(30, {});
  expect(draw).toHaveBeenCalledTimes(4);
  turns[0].resolve({ success: true, fullResponse: 'Done' });
  await turn;
  engine.renderer.xr.isPresenting = false;
  tick(40);
  expect(draw).toHaveBeenCalledTimes(5);
});

it.each(['reset', 'error', 'urgent'])('restores flat rendering on %s and ignores stale output', async reason => {
  const { tick, draw, chat, turns } = rig();
  tick(0);
  const first = chat.ask('First');
  const second = chat.ask('Second');
  turns[0].responseCallback({ text: 'Late' });
  turns[0].resolve({ success: false });
  await first;
  tick(10);
  expect(draw).toHaveBeenCalledOnce();
  if (reason === 'error') {
    turns[1].reject(new Error('test'));
    await second;
  } else {
    if (reason === 'urgent') await chat.ask('I want to kill myself');
    else chat.reset();
    turns[1].resolve({ success: false });
    await second;
  }
  tick(20);
  expect(draw).toHaveBeenCalledTimes(2);
});
