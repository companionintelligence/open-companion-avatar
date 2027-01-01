# Speech-triggered startup in XR

Start with a new conversation. The first detected utterance can start loading while the visitor is speaking. A typed question uses the ordinary route. Later turns keep the conversation history. The private visionOS room uses a separate gateway.

## WebXR and the shared mobile web client

Use the same-origin chat proxy and an authenticated Companion Hub pool. Keep the inference key on the server. Set `APP_UPSTREAM=openai`, `APP_OPENAI_URL=https://<your-hub>/api/inference/pool/v1` and `APP_OPENAI_API_KEY` on the proxy. The browser setting is `llm.llm_provider="proxy"` with `llm.proxy_url="/api/chat"`.

| Server and client model | Additional settings | First spoken turn |
|---|---|---|
| `qwen4:35b-a3b` | Set `APP_SPEECH_LOAD=1` on the proxy and `llm.speech_load=true` in the client runtime config. The local Hub demo exposes the setting with the same environment flag. | One empty load on the Hub's Ollama route. The answer uses the same session hint without waiting for the load. |
| `ci-avatar-selective-35b-a3b` | Requires a selective worker advertising this alias. | The worker receives the current system instruction. The accepted transcript commits the matching reservation once. |

Set both `APP_OPENAI_MODEL` and `llm.proxy_model` to the model in the table. Use an access-controlled deployment. The proxy holds a server credential and its chat route is not a login screen. Session affinity is a routing hint. Verify the serving node separately.

Tap **Talk to June**, speak, then choose **Send voice**. With a supported microphone and auto-submit, the voice detector can instead trigger preparation. The detector uses a shorter silence window for the opt-in remote conversational path. Noise, manual dictation, browser recognition, local commands, accepted replies and mic cancellation are exercised by [agent tests](../packages/core/src/services/useAgent.voiceTurns.dom.test.tsx) and [push-to-talk tests](../packages/core/src/services/stt/useJuneTalk.dom.test.tsx).

Follow-ups can also [prepare complete prior exchanges](../apps/proxy/SELECTIVE-VOICE.md#optional-follow-up-prefill) on a compatible selective worker. This is off by default. A preflight never prompts for chat consent. On the selective route, a changed instruction, changed endpoint, a change in the selected history or an expired reservation prevents a commit. The client waits at most 120 ms for an outstanding acknowledgement after recognition. The normal chat request may still encounter a busy worker. Do not replay a failed commit. The worker must enforce ticket expiration, exclusivity and the input window. See [client lifecycle tests](../packages/core/src/services/llm/models/speechTurn.node.test.ts) and [proxy tests](../apps/proxy/test/speech.test.ts).

## Native visionOS room

Enable `AVATAR_ROOM_SPEECH_START=1` with `AVATAR_ROOM=1` on the private [room gateway](../scripts/live-stories/README.md). Verify the load-only request and authentication with [room tests](../scripts/live-stories/room.test.mjs). Existing gateways retain connect-time preparation.

## Measure the answer

Measure from the final audible visitor sample to the first audible **generated answer**. Log disclosure playback, recognition, first token, synthesis and playback separately. Record the model, node, system length, whether the speech engines and model were newly loaded, and whether the relay was already connected. Retain all trials, including routing misses. Keep account data, tickets, transcripts and recordings out of public CI logs.
