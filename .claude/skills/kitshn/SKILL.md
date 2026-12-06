---
name: kitshn
description: Deploy an app repo with kitshn v3, write or fix its kitshn.config.ts, run an app locally with kitshn try, run commands on a kitshn machine (kitshn run, ssh, cp, forward, jobs), call kitshn ops through the CLI, /op or /mcp, or handle a kitshn approval (/ask link, exit code 3). Use when a repo has or needs kitshn.config.ts, when a task names kitshn, a kitshn card, room, wire, machine or deploy, or when a task asks how to host, deploy, share or reach something with kitshn.
license: MIT
---
<!-- kitshn edge-449dbacbc9d6. Update it with: kitshn skill install --repo -->

# kitshn

kitshn deploys apps from a repo to the Cloudflare edge and to the owner's machines. Each app is a **card** in a **room**. **Wires** on a room or a card give a member `view`, `use` or `control`. The built-in member `everyone` stands for anyone, signed in or not: a `view` Wire for `everyone` opens a card or room to the world.

The source of truth is [docs/v3/architecture.md](https://github.com/Yarden-zamir/kitshn/blob/main/docs/v3/architecture.md). Run `kitshn` with no arguments to print CLI usage.

## Choose how to ship

| Need | Field in `kitshn.config.ts` | Target |
| --- | --- | --- |
| Docker Compose app (with or without `build:`) | `compose` | A placed `compose-app` card on a machine. |
| Static website on Cloudflare (supports `_headers`, `_redirects`, multi-hostnames) | `"cf-app"` with `assets` | A `cf-app` card (Workers Static Assets). |
| Cloudflare Worker (optional `assets`, `kv`, `durableObjects`, `crons`, `vars`) | `"cf-app"` with `main` | A `cf-app` card on the edge. |
| Small folder or single file in R2 | `site` or `file` | A `site` or `file` card (`files.publish`). |
| TCP or UDP game server port | `ports` | A `ports` card on a machine. |
| Custom external plugin | `plugin` | `<kind>.deploy`. |

## The recipe: `kitshn.config.ts`

The file holds values only: one object literal, with no loops, conditions, calls or other imports. kitshn reads it as data and never runs it.

```ts
import { defineApps } from "kitshn";

export default defineApps({
  web: {
    compose: { file: "compose.yml", hostname: "web.example.com", runsOn: ["docker", "arch:arm64"] },
    room: "Games",
    previews: {
      hostname: "web-pr-{pr}.example.com",
      stores: { "web-secrets": "web-preview-secrets", flags: null },
    },
    stores: {
      "web-secrets": { kind: "secret-store", keys: ["DATABASE_URL"] },
      flags: { kind: "value-store" },
    },
    backup: { paths: [], service: "db", dump: ["sh", "-c", "pg_dump -U app app > /data/dump.sql"] },
  },
  docs: {
    "cf-app": { assets: { folder: "dist" }, hostname: ["docs.example.com", "example.org"] },
    previews: { hostname: "docs-pr-{pr}.example.com" },
    needs: { apps: ["web"] },
  },
  api: {
    "cf-app": {
      main: "server/worker.ts",
      compatibilityDate: "2026-10-01",
      build: "npm ci && npm run build",
      assets: { folder: "web/dist", runWorkerFirst: true },
      durableObjects: { STORE: "AppStore" },
      hostname: "api.example.com",
    },
  },
});
```

- One app: `export default defineApp({ ... })`; its key is `app`. Several: `defineApps`, up to 10 apps.
- Write no card ids for the apps. In GitHub Actions, a `compose` or `"cf-app"` app without `card` finds its card by repo and app key (`deploy.ensure_card`). The first deploy of a new app asks the Owner to create the card: see [Approvals](#approvals-askaskid-and-exit-code-3).
- `card` (optional escape hatch): the card id that the app deploys to. Set it to deploy onto a named card, or to deploy a `compose` or `"cf-app"` app from outside GitHub Actions. Other apps (`site`, `file`, `ports`, `plugin`) deploy to the card with the app key as id when `card` is missing.
- `room` (`compose` and `"cf-app"` without `card` only): the Room (name or id) of the card that a first deploy creates, Private without it. kitshn reads it only then; after that, the map decides. To open the card to everyone, pick a Room with an `everyone` Wire or wire `everyone` on the map.
- `branch`: optional push branch filter in GitHub Actions (defaults to the repository's default branch).
- `compose: { file, hostname, port?, build?, runsOn? }`:
  - `runsOn`: the labels that a machine needs to run a new card, such as `["docker", "os:linux", "arch:arm64"]`. Default `["docker"]`. Labels are lowercase letters, digits, `.`, `_`, `:` and `-`.
  - `hostname` accepts one hostname or up to 5 hostnames (`string | string[]`, extra zones via `KITSHN_ZONES`).
  - Without `port`, the app serves HTTP on `$KITSHN_DEFAULT_SOCKET` (`$KITSHN_SOCKET_DIR/default.sock`).
  - Every service gets these values in its environment, with no line in the Compose file: `KITSHN_RECIPE`, `KITSHN_ENVIRONMENT`, `KITSHN_DEPLOYMENT`, `KITSHN_DEFAULT_SOCKET`, `KITSHN_SOCKET_DIR`, `KITSHN_DATA_DIR`, `KITSHN_LOG_DIR`, `KITSHN_PARAMS_FILE`, `KITSHN_ACCESS_TEAM_DOMAIN`, `KITSHN_ACCESS_AUDIENCES`, and the secrets and variables below. A value that a service sets itself wins. The paths are paths on the machine: mount them, such as a volume `${KITSHN_SOCKET_DIR}:/run/app`. `${VAR}` in the Compose file reads the same values.
  - When `file` uses `build:` (or `build: true`), kitshn uploads a source tar.gz (including `.git`, excluding `./node_modules`) to R2 and runs `docker compose -p <cardId> up -d --build` asynchronously on the target machine.
- `"cf-app": { main?, compatibilityDate?, compatibilityFlags?, build?, assets?, kv?, durableObjects?, crons?, vars?, hostname? }`:
  - Set `main` (Worker), `assets` (static site), or both. A Worker with `main` needs `compatibilityDate`. TypeScript `main` modules are bundled with esbuild automatically.
  - Supports `KITSHN_ARTIFACT_PATH` / `KITSHN_ARTIFACTS` from an earlier build job.
- `previews`:
  - `hostname`: pattern containing `{pr}` (e.g. `app-pr-{pr}.example.com`). Pull requests create an ephemeral preview card (`<base>-pr-<pr>`) on the same machine as the prod card, and closing the PR tears it down (including Compose volumes). The prod card must exist first: deploy the default branch once. Same-repo PR previews are trusted by default (`DEPLOY_PREVIEW_TRUST=same-repo`), and per-repo `repo` cards can override trust mode or allow/block actors in Ports & repos.
  - `room`: the Room **id** (not a name, see `kitshn state`) of the preview. Without it, the preview goes to Private. The repo needs `control` on that Room, unless it is the Room of the prod card or Private. kitshn reads `room` only when it creates the preview card.
  - `stores`: swap a store card for previews, or set `null` to leave it out.
- Secrets and variables:
  - `KITSHN_<NAME>` GitHub secrets and variables reach the app as `<NAME>`.
  - `stores` keys are the ids of existing `secret-store` or `value-store` cards. kitshn does not create a store card: make it on the map first. `kind` names the store type. `keys` limits the values; without `keys`, the app takes every value of the store.
  - Both go to `compose`, `"cf-app"` with `main`, and `plugin` apps. A store value wins over a `KITSHN_<NAME>` value with the same name.
- `needs.apps`: deploy after those apps of the same file.
- `actions` (`compose` only): named commands that callers run on the card with `kitshn do <card> <name> [param=value]...`. Each is `{ title, level: "use" | "control", run: [argv], service?, params? }`. A `{param}` in `run` takes its value inside that one argument, never splitting it. A param is `{ type: "int", min, max }`, `{ type: "enum", values }` or `{ type: "string", pattern, maxLength? }`; a string value cannot start with `-`. With `service`, the Action runs in that Compose service; without it, on the machine, which needs `exec.run` or full `control` on the machine to deploy. A `service` cannot start with `-`. A Wire grants one Action with `ops: ["action.<name>"]`, or all with `ops: ["action.*"]`. Each deploy writes the recipe's Actions to the card, so a dropped Action goes away.
- `backup` (machine apps only): `compose` takes `paths: []` with `dump` + `service`; `ports` takes 1 path; `plugin` takes 1+ paths. Backups are off until the kitshn admin sets the Worker variable `KITSHN_V3_BACKUP=1` (with `KITSHN_BACKUP_KEY`). Then they run daily at 03:00 UTC (with a measured R2 guard) and on demand via `backup.run`, `backup.list`, and `backup.restore`.

## GitHub Actions workflow

Use the shared v3 deploy workflow:

```yaml
on:
  push:
  pull_request:
    types: [opened, synchronize, reopened, closed]
  workflow_dispatch:

permissions:
  contents: read
  id-token: write

jobs:
  kitshn:
    uses: Yarden-zamir/kitshn/.github/workflows/kitshn-deploy.yml@main
    secrets: inherit
    # with:
    #   server: https://kitshn.<zone>   # the default is https://kitshn.yarden-zamir.com
```

- The workflow signs in with the repo's GitHub Actions OIDC token, through `/deploy/op/*`. A pull request from a fork gets no token, so it does not deploy.
- The `repo:<owner/name>` Member needs a `control` Wire on each card that it deploys to. The approval of a first deploy adds that Wire. For a card that you name with `card`, add the Wire on the map yourself.

## The CLI

| Command | What it does |
| --- | --- |
| `kitshn check [--dir <app>]` | Checks `kitshn.config.ts` and prints each app as `<key>: <plugin> → <card>`. Calls no server. |
| `kitshn deploy [--dir <app>] [--app <key>]` | Deploys each app (or tears down closed PR previews) in `needs` order. |
| `kitshn logs <card> [--plugin <kind>] [--live] [--tail <n>] [--dir <app>]` | Calls `<plugin>.logs`, or with `--live` follows `<plugin>.logs_live` in a Session. `--tail` is 1 to 5000, default 200. |
| `kitshn share <file\|localhost:<port>> --card <id> --hostname <name>` | Publishes a file, or shares a local port, and prints its address. |
| `kitshn try [--dir <app>] [--app <key>] [--port <n>] [--env KEY=VALUE]... [--check]` | Runs one `compose`, `"cf-app"` or `site` app on `127.0.0.1`. Store values come from `.env.local` and `--env`. `--check` stops after the route check. |
| `kitshn op <name> [<json input> \| --input <file\|->] [--passkey] [--body <file>] [--intent <text>]` | Calls any kernel or plugin op. `--input` reads the JSON input from a file, or from stdin with `-`: use it for an input that is too large for an argument (keep the JSON small when combined with `--body`, because it travels in a header). |
| `kitshn login [--passkey]` | Logs a person in through the browser (needs `cloudflared`) and keeps the Access tokens in the OS keychain, or in a 0600 file. `--passkey` also logs in to the passkey route. |

- Every command but `check` and `try` needs `--server <url>` or `KITSHN_SERVER`.
- Credentials: `KITSHN_TOKEN=<client id>:<secret>` (an Access service token), the OIDC token of a GitHub Actions run with `id-token: write`, or a person's `kitshn login`.
- `--intent <text>` on any command that calls an op tells the approver why, if the call waits for approval.
- Exit codes: `0` ok, `1` refusal or failure, `2` bad arguments, `3` waiting for approval (`/ask/<askId>`).

## Machines: run, ssh, copy, forward

A machine is a `place` card. Name it by its machine name or its card id. Each command calls one op under the one rule, so a Wire or an Ask gates it like any op.

| Command | What it does |
| --- | --- |
| `kitshn run <machine> [-n] [--cwd <dir>] [--env K=V]... [--secrets <store>]... [--detach] [--notify] [--json] [--timeout <s>] -- <command...>` | `exec.run`: runs the command with stdin, stdout and stderr byte for byte, and exits with its exit code (128 + the signal number when a signal ended it). `-n` sends no stdin. `--secrets` puts the keys of a store card in the environment (it needs `use` on the store). `--json` waits on kitshn and prints `{ exitCode, signal, stdout, stderr, truncated }`, with no stdin and output capped at 256 KiB; `--timeout` goes with `--json` only. `--detach` prints the Job id and leaves the Job running. `--notify` pushes you when it ends. |
| `kitshn do <card> <action> [<param>=<value>]... [--secrets <store>]... [--stdin] [--detach] [--json]` | Runs an Action of the card (`action.<name>`) with typed params. An Action takes no `--env`: its environment comes from its `--secrets` stores only. |
| `kitshn ssh [<user>@]<machine> [--user <name>] [-- <command...>]` | Runs OpenSSH with a short-lived key and certificate (`exec.ssh`), through kitshn: no open port and no key on the machine. It logs in as the user that the machine's daemon runs as, the only user that it may name. The first `kitshn ssh` to a machine keeps its host key in `known_hosts` of the kitshn config folder (`~/.config/kitshn`). |
| `kitshn forward <machine> <port>[:<local>]` | Forwards a TCP port of the machine's loopback to `localhost` (`exec.forward`). Needs no sshd. Runs until Ctrl-C. |
| `kitshn connect <port card> [--port <local>]` | Connects to a TCP `port` card on `localhost` (`ports.connect`) and prints `connect to localhost:<port>`. |
| `kitshn cp <from> <to>` | Copies a file or folder into the folder `<to>` as a tar stream. One side or both are `<machine>:<path>`; between two machines, the bytes pass through this client. |
| `kitshn jobs <machine\|card> [<jobId>] [--json]` | Lists the Jobs of a card, or shows one. |
| `kitshn jobs logs\|attach\|stop <machine\|card> <jobId> [--follow] [--stdin]` | Reads the output of a Job (`--follow` until it ends), attaches to a running Job, or stops it. |
| `kitshn asks [--json]` and `kitshn asks wait <askId\|link> [--timeout <s>]` | Lists your pending Asks, or waits for one: exits 0 approved, 1 denied or expired, 3 still waiting. |
| `kitshn-ssh <host> <command...>` | An ssh for `GIT_SSH_COMMAND=kitshn-ssh` and `rsync -e kitshn-ssh`: runs the command through `kitshn run` with `sh -c`. On a joined machine, the daemon binary has the same shim as `kitshn ssh-shim` (`GIT_SSH_COMMAND="kitshn ssh-shim"`). |

- `run`, `ssh` and `cp` exit with the remote exit code; a failure of kitshn itself exits 255, as ssh does. An Ask still exits 3.
- The first Ctrl-C sends INT to the command; a second one closes the Session, which stops it.
- Bytes flow in a Session: one WebSocket straight to the machine's session host (`kitshn-s-<placeId>.<zone>`). It needs `KITSHN_TOKEN` or a `kitshn login`; an attested agent on a joined machine goes through its daemon. A GitHub Actions run has no Session: use `kitshn run --json`. When the dial fails, the CLI says why (no session host yet, Access refused, the tunnel is down).

### Approvals: `/ask/<askId>` and exit code 3

When a wire requires approval, the CLI prints `<server>/ask/<askId>` on stderr and exits `3`. After approval, run the same command again. The apps that `needs` the waiting app do not deploy in that run.

The first deploy of a `compose` or `"cf-app"` app without `card` is such an approval (`deploy.ensure_card`). For a `compose` app, the `/ask` page lists the live machines that carry every `runsOn` label (updating live if labels are added after the Ask was created), and the approver picks one. On approval, kitshn automatically reruns the GitHub Actions workflow, creates the card, grants a `control` Wire to the repo, and later deploys find it without an Ask.

## Call kitshn as an agent

Every owner ability is an op. Three routes run the same ops under the same rule:

- `POST <server>/op/<name>` with the JSON input as the body.
- `POST <server>/mcp`: an MCP server (JSON-RPC 2.0 over HTTP POST) with `initialize`, `tools/list` and `tools/call`. Its tools are the kernel ops and the plugin ops that take and give JSON.
- `kitshn op <name> '<json>'`.

Rules for all three:

- Send the Access service token as the `cf-access-client-id` and `cf-access-client-secret` headers. The CLI reads them from `KITSHN_TOKEN`.
- The answer is `{ ok: true, data }`, `{ ok: false, error }`, or `{ ok: false, askId }`. With `askId`, give the approver `<server>/ask/<askId>`. Read `ask.read { askId }` until its `state` is `approved`, then make the exact same call again: it runs once. `denied` and `expired` mean that the same call does not run.
- A `tools/call` result carries the same object. An Ask result also has `state: "pending"`, the full `askUrl` and a `message`, with `isError: false`.
- Tell the approver why you ask: the `x-kitshn-intent` header (URI-encoded) on `/op`, `--intent` on the CLI, or the `_intent` argument on `/mcp`. Ask for a window with `x-kitshn-ask-duration` or `_duration` (`once`, `15m`, `1h`, `24h`, `forever`).
- An op with a raw body (`files.publish`) is not an MCP tool: use `/op/<name>` or `kitshn share`.
- An op that moves bytes (`exec.run`, `exec.ssh`, `exec.forward`, `ports.connect`, `jobs.attach`, `compose.logs_live`) answers a Pass for a Session, which the CLI opens: use the commands of [Machines](#machines-run-ssh-copy-forward). Over `/op` or `/mcp`, `exec.run` with `wait: true` answers the exit code and the output with no Session.
- A Wire with a passkey step needs `/op/passkey/<name>` (`--passkey`) from a passkey session. MCP has no passkey route: ask a person to do it on the map.
- `/api/state` and the map are for people only. Read the map with the `state.read` op.

### On a joined machine

The `kitshn` binary of the daemon also runs the CLI above. It takes the server from `machine.json` when `KITSHN_SERVER` is not set. These commands read kitshn:

| Command | What it reads |
| --- | --- |
| `kitshn state [--json]` | The Rooms, cards, places, Wires and Asks that this identity reaches (`state.read`). |
| `kitshn inspect [<cardId>] [--json]` | The diagnostics of one card, or of the whole kitshn (`diagnostics.read`). |
| `kitshn plugins [--json]` | The edge and machine plugins, their ops and the runtime flags (`plugins.list`). |
| `kitshn ops [--json]` | The ops that kitshn offers as MCP tools (`/mcp` `tools/list`). |
| `kitshn status [--json]` | This machine, its key and its daemon. |

Each command that calls kitshn needs one identity:

- `KITSHN_ATTEST=<token>` or `KITSHN_ATTEST_FILE=<file>`: the attested agent that a plugin (such as T3 Code) gave you. kitshn acts as that agent alone, and the machine token only gets it through Access.
- `KITSHN_TOKEN=<id>:<secret>`: that service token.
- A person's `kitshn login`, for the commands of the app CLI above.
- `--as-machine`: the whole machine. Use it only when the task asks for it.

When you cannot read `machine.json`, a command with `KITSHN_ATTEST` goes through the daemon socket (`KITSHN_PLUGINS_SOCKET`, else `/run/kitshn-plugins/plugins.sock`).

## Debug a failed deploy

| Message or sign | Cause and fix |
| --- | --- |
| `kitshn.config.ts has N issue(s)` | Run `kitshn check` and fix each named path. |
| `Refused: needs control on ...` | Add a `control` Wire for `repo:<owner/name>` on the card in kitshn. |
| `waits for approval` and exit 3 | Give the `/ask` link to the approver, then run the same command again. |
| `kitshn finds the card of an app without card only in a GitHub Actions run` | Deploy from GitHub Actions, or set `card` in `kitshn.config.ts`. |
| `skipped (no previews.hostname configured for pull requests)` | Add `previews.hostname` to preview that app. |
| A Compose app gives no answer | Mount `${KITSHN_SOCKET_DIR}` into the container and serve HTTP on `default.sock` in it, or set `port` in the recipe. |
| A Compose container misses a value | Pass it on in the Compose file: `environment: { NAME: ${NAME} }`. |
