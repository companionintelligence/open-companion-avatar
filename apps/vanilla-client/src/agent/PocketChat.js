import { dangersIn, urgentReply } from '../../../../packages/core/src/services/llm/config/urgentReply.ts';
import { PocketModel } from '../../../../packages/core/src/services/llm/models/llmPocket.ts';

// This is a separate conversation, never an Agent fallback. The only input
// is a deliberate text submission. Answers are displayed as inert text.
export class PocketChat {
  constructor(events, model = new PocketModel()) {
    this.events = events;
    this.model = model;
    this.turn = 0;
    this.waiting = false;
    events.on('user-text', (text) => this.ask(text));
    events.on('pocket-reset', () => this.reset());
  }

  _waiting(value) {
    if (this.waiting === value) return;
    this.waiting = value;
    this.events.emit('pocket-waiting', value);
  }

  reset() {
    this.turn++;
    this._waiting(false);
    this.model.dispose();
    this.events.emit('chat-cleared');
    this.events.emit('agent-state', 'idle');
  }

  async ask(input) {
    const text = input.trim();
    if (!text) return;
    const interrupt = ++this.turn;
    const dangers = dangersIn(text);
    if (dangers.length) {
      this._waiting(false);
      this.model.clear();
      this.events.emit('crisis-help', dangers);
      this.events.emit('agent-state', 'idle');
    }
    this.events.emit('chat', { role: 'user', text });
    if (dangers.length) {
      this.events.emit('chat', { role: 'assistant', text: urgentReply(text).response });
      return;
    }

    this._waiting(true);
    this.events.emit('agent-state', 'thinking');
    const current = () => interrupt === this.turn;
    try {
      const answer = await this.model.answer({
        userMessage: text,
        interrupt,
        latestInterrupt: () => this.turn,
        responseCallback: (part) => {
          if (current() && part.text?.trim()) this._waiting(false);
        },
        statusCallback: (status) => {
          if (current()) this.events.emit('agent-state', status.color === 'loading' ? status.text : 'thinking');
        },
      }, 'Companion');
      if (!current()) return;
      if (!answer.success || !answer.fullResponse) throw new Error('No local reply');
      this.events.emit('chat', { role: 'assistant', text: answer.fullResponse });
    } catch {
      if (!current()) return;
      this.model.dispose();
      this.events.emit('chat', {
        role: 'assistant',
        text: 'Pocket could not reply on this device. Check WebGPU, local model files and free storage. The chat was not sent to a server.',
      });
    } finally {
      if (current()) {
        this._waiting(false);
        this.events.emit('agent-state', 'idle');
      }
    }
  }
}
