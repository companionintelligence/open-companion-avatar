# June’s outbound host

The WebSocket client dials `wss://opencompanion.org/api/june/host` and checks TLS without following redirects. The Worker authenticates visitors and supplies the system message. The host accepts health, bounded chat, timed speech and cancellation. It has no listening TCP port and accepts no destination, credentials or model settings from messages. See the [transport and placement tests](relay.test.mjs).

This deployment uses a **dedicated** 4,096-token Qwen4 process. A successful turn here cannot prove Hub pool routing. The host checks the resident model digest, context and GPU placement over the private inference socket before and after streaming. It requests at most 140 new tokens. For speech it uses the [museum pool](../../../scripts/rooms/SPEECH-POOL.md) and the [guide’s WAV and viseme conversion](../../../scripts/rooms/guide.mjs).

## Prepare the machine

1. Use a dedicated unprivileged Linux account with Node 26. Releases before 22.20 cannot make the quantum-safe TLS connection to the Worker. Install the existing dedicated Qwen service and its private socket at `/run/ci-june-qwen.sock`. Start one museum speech pool at `/run/user/<uid>/companion-avatar-speech/speech.sock`. Both sockets must belong to the service user with mode 0600. Use the independent service checks below before allowing any visitor traffic.
2. Stage a read-only release of the repository under `~/.local/share/companion-avatar/relay/<release>`. The deployed host needs the files in this directory, the guide and speech pool, their script dependencies, the local urgent response module and the live stories JSON. The release must retain repository-relative paths. Do not copy developer environments, keys, recordings or diagnostic logs.
3. In the staged release, install the exact `ws` dependency in `ops/june/host/node_modules`. An offline release can use the package from a frozen installation of the repository lockfile. No optional native modules are needed. Run the tests below. Point `~/.local/share/companion-avatar/relay/current` at that release.
4. Provision an independent random bearer value in the Worker secret store and in the service account’s `~/.config/companion-avatar/june-relay.secret`. Use 32 random bytes encoded as unpadded base64url. Set the directory to 0700 and the regular file to 0600. Store only the file path in `JUNE_RELAY_FILE`. Never put the value in shell arguments, a web build, a Hub credential file or a repository.
5. Adapt the Node executable path in the [user service](companion-avatar-relay.service) to the existing installation. Install it under `~/.config/systemd/user/`. The account must have a user manager at boot if unattended startup is needed.

## Verify and activate

From the staged release root, check local behavior before starting the network client.

```sh
node --experimental-strip-types --test ops/june/host/relay.test.mjs
node --experimental-strip-types --input-type=module <<'JS'
import { localHost } from './ops/june/host/host.mjs'
console.log(await localHost().health(AbortSignal.timeout(3000)))
JS
```

Then activate the user unit after the Worker and the protected credential are ready.

```sh
systemctl --user daemon-reload
systemctl --user enable --now companion-avatar-relay.service
systemctl --user is-active companion-avatar-relay.service
journalctl --user -u companion-avatar-relay.service -n 5 -o cat
```

The client writes connection transitions only. An active process can be waiting for a reconnect. Check for a connection, an authenticated health response, a complete streamed answer and a nonempty timed WAV. Confirm unauthenticated visitors cannot invoke those operations. The [protocol tests](relay.test.mjs) cover malformed inputs, cancellation, bounded concurrency, model mismatch, disconnection and secret-file handling.

## Stop or roll back

Disable new visitor traffic in the Worker first. Stop and disable the outbound connection with `systemctl --user disable --now companion-avatar-relay.service`. The independent model and speech services remain available to private clients. To roll back, select the previous verified release, restore the matching unit and repeat the checks. Rotate both copies of a retired credential together through the private provisioning path.
