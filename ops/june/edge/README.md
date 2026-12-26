# June on the public site

Visit [Live chat](https://opencompanion.org/live). Approve Companion Avatar in the Portal, return to the original tab, and open Bay 07. To end the visit use **Settings → Manage live chat or sign out**. The [browser tests](../../../packages/core/src/config/hostedJune.dom.test.tsx) cover regular tours, explicit live visits, saved personal settings and expired links.

## Separate the three connections

| Connection | What it does |
| --- | --- |
| Visitor → Worker | The [gateway](worker.mjs) accepts only the listed paths on the canonical HTTPS host. The gateway requests openid and email. The registered Avatar device client can also receive read permission for a Memory selected in Portal. The gateway checks only userinfo, immediately revokes the device grant and discards both tokens. It never calls Memory. Failed revocation prevents a site session. If Portal is down during that step, the visitor can remove the device from account settings. Only a verified, invited email can obtain a short-lived, host-only session. The browser receives no Portal credential, worker secret or model URL. |
| Worker → voice host | One outbound authenticated WebSocket connects the [private adapter](../host/README.md) to a Durable Object. Only bounded chat, timed speech, health and cancellation frames use that channel. No arbitrary URL, tool, storage or account access is exposed. |
| Private recording harness → Hub | Separate operators may record a consented test using a temporary inference-only Hub grant. Production never uses that grant. A successful live reply on the public website uses the dedicated model and cannot be counted as a Hub-pool measurement. |

The worker keeps the unredeemed device code only for the approval window. Session records contain digests, expiry and rate counters. They have no conversation history. A periodic alarm removes expired records. Signing out invalidates the session on the server. A change to the invitation list also invalidates the previous sessions. Follow the [gateway tests](gateway.test.mjs) and [host tests](../host/relay.test.mjs) when changing session or transport behavior.

## Operations

From this directory with a trusted Cloudflare operator account, use a deployment without public routes for initial provisioning. The Worker requires its SQLite-backed Durable Object binding and two secret bindings.

* Set `JUNE_ACCOUNTS` to an explicit comma-separated list of invited emails. An empty list denies access. Do not put the list in a public config or commit.
* Provision a high-entropy URL-safe shared key for `JUNE_RELAY_SECRET` and the [host's protected file](../host/README.md). Use a secret manager or pipe to Wrangler, never command-line arguments or browser variables. Start the host after binding the host route.
* Run `node --test gateway.test.mjs ../host/relay.test.mjs` on Node 24, then `wrangler deploy --dry-run`. Review the exact routes in [wrangler.toml](wrangler.toml) against existing routes. Deploy with `wrangler deploy --keep-vars` only to the intended zone. Pages and the Worker deploy independently. A Pages preview has no production secrets.
* Verify a guest gets empty config and 401 for chat and timed speech. A signed-in session should see a working health check, a chunked response ending in a done event and a 24 kHz WAV with its own visemes. Sign out and repeat the refused request. Check that the guest tour still loads.
* The gateway allows 12 chat and 48 speech calls per minute per account and a global limit of 24 chat and 96 speech calls. The host has one chat lane. Keep the invitation list small. The browser must use short breaths for responsive speech.
* If an incident requires stopping live traffic, disable invitations, revoke the Worker session policy and stop the outbound relay. Remove only the route IDs belonging to this Worker to return those paths to Pages. Leave the website, DNS and unrelated routes in place. To restore service, verify the binding, pair credentials, confirm host placement and repeat sign-in through sign-out.

The [Portal client](portal.mjs) accepts the registered device page only and rejects redirects. The [request policy](policy.mjs) fixes model, guide instructions and history limits and preserves the app's urgent-response handling. The hosted mode does not activate remote speech recognition. The website's microphone, when enabled by the visitor, follows browser speech recognition settings.
