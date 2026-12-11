# SIGNAL — HTTP Workbench

A keyboard-driven API client with a deliberately sharp, terminal-inspired interface. Requests are routed automatically — through a Cloudflare Worker relay when it helps, straight from the browser when it doesn't — so you can inspect the wire, run assertions, and generate client code without babysitting a proxy toggle.

![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-7-646cff?logo=vite&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-f38020?logo=cloudflare&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-9dff4f)

## Features

- **Full request editor** — method, URL, query params, headers, JSON / raw / form-data bodies, and file uploads.
- **Multi-request tabs** — keep several requests open at once with Postman-style tabs, each with its own edits, auth, scripts, and response. Close with the tab's X (or middle-click) and add one with "+".
- **Three auth modes** — Bearer, Basic, and API key, generated at send time with environment variables resolved.
- **cURL import that survives real terminals** — paste commands copied from bash, PowerShell, cmd, or browser DevTools. Stray `^` and backtick continuations are cleaned up automatically.
- **Automatic routing** — requests are relayed through a Cloudflare Worker to bypass CORS, and fall back to the browser when the relay is unreachable. There is no proxy/direct switch to manage.
- **Ignore SSL certificate errors** — like Postman, a certificate check that would fail (expired, self-signed, or missing an intermediate) is bypassed by the local Node relay, so the request still completes. Toggle it in **Environment → Network**.
- **Responsive collections rail** — the sidebar opens on wide screens and tucks away on narrow ones, following the viewport as it changes.
- **Response inspector** — status, timing, size, headers, pretty/raw body, JSON syntax highlighting, copy, and download (including binary responses).
- **Assertions & scripts** — pre-request scripts plus post-response tests (`toBe`, `toEqual`, `toContain`, `toMatch`, `toHaveProperty`, and more).
- **Collections & folders** — create, rename, duplicate, delete, import, and export requests, persisted in `localStorage`.
- **Environment variables** — use `{{name}}` anywhere in the request; values are stored locally and never sent to a third party.
- **History** — searchable run log of recent requests with status and duration.
- **Command palette** — `Ctrl/Cmd + K` to jump to any saved request or action.
- **Five code generators** — cURL, JavaScript `fetch`, Python `requests`, Node `axios`, and PHP cURL.

## Quick start

Requirements: Node.js 20.19+ or 22.12+, and npm.

```bash
npm install
npm run dev
```

Open the printed local URL (usually `http://localhost:5173`).

On Windows PowerShell, use `npm.cmd` if script execution is blocked:

```powershell
npm.cmd install
npm.cmd run dev
```

### Relays

`npm run dev` starts a small Node relay on `http://127.0.0.1:8788/proxy` automatically. It speaks the same protocol as the Cloudflare Worker but, unlike a Worker, it can genuinely disable TLS certificate validation — that is what powers **Ignore SSL certificate errors** locally. Stop it with `SIGNAL_LOCAL_RELAY=off npm run dev` if you don't want it.

Requests are routed automatically: in development the local relay is tried first, then the relays listed in `VITE_PROXY_URL`, then the browser. A deployed build tries `VITE_PROXY_URL` in order and only falls back to the local relay if none of them answer. Nothing is exposed in the UI.

To run the Worker locally as well (optional):

```bash
cd api-tester-proxy
npm install
npm run dev
```

Then set `VITE_PROXY_URL=http://127.0.0.1:8787/proxy` in a `.env.local` file at the project root and restart the dev server.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl/Cmd + K` | Open the command palette |
| `Ctrl/Cmd + Enter` | Send the current request |
| `Ctrl/Cmd + S` | Save or update the current request |
| `Ctrl/Cmd + N` | Start a new request |
| `Ctrl/Cmd + B` | Toggle the collections sidebar |
| `Ctrl/Cmd + Shift + C` | Import a cURL command |
| `Alt + 1…6` | Jump between request tabs |
| `Esc` | Close overlays and drawers |

## cURL import

Paste a command anywhere in one of these ways:

1. Press `Ctrl/Cmd + Shift + C` or click **Import cURL**.
2. Paste directly into the URL field — the app detects cURL and autofills the editor.
3. Type or paste a cURL command into the URL field and press Tab/Enter.

Bash (`\`), PowerShell (`` ` ``), and cmd (`^`) line continuations are normalized, including the caret artifacts left behind when a multi-line command collapses onto one line.

## Configuration

### Frontend

Set `VITE_PROXY_URL` at build time to the relay(s) the deployed app should use — a `.env.local` file for local builds, environment variables in the Netlify dashboard for the site:

```bash
# Netlify Function (recommended: same origin, real TLS bypass)
VITE_PROXY_URL=/proxy

# Worker fast path, Netlify Function for certificate failures
VITE_PROXY_URL=https://your-worker.workers.dev/proxy,/proxy
```

The value is a comma-separated list tried in order. **Ignore SSL certificate errors** in **Environment → Network** controls TLS verification: when it is on, a relay that reports a certificate failure (Cloudflare `525`/`526`, or an `x-proxy-tls-error` response) is skipped and the next relay is used, with the browser as the final fallback.

### Certificate bypass when deployed

A Cloudflare Worker **cannot** skip TLS verification — there is no `rejectUnauthorized` equivalent — so an origin with an invalid or incomplete certificate (for example `beta.shramsuvidha.gov.in`) always answers `526`. TLS bypass therefore has to happen on plain Node.

The repository ships `netlify/functions/relay.mjs`, which Netlify serves at `/proxy` (configured in `netlify.toml`). It speaks the same protocol as the Worker, sets `rejectUnauthorized: false` when the app asks for it, blocks private hosts, and streams responses. Point Netlify's `VITE_PROXY_URL` at `/proxy` (or put it second in a comma-separated list) and redeploy — no extra hosting required.

If you prefer a separate relay, `api-tester-proxy/node-relay.mjs` is a zero-dependency Node server that does the same thing. It listens on `$PORT` (or `RELAY_PORT`, default `8788`), binds `0.0.0.0` when the platform sets `PORT`, answers `GET /healthz`, and ships with a Dockerfile:

```bash
ALLOWED_ORIGINS=https://apitesterpro.netlify.app node api-tester-proxy/node-relay.mjs
```

### Proxy worker

Configuration lives in `api-tester-proxy/wrangler.jsonc`:

| Variable | Purpose |
| --- | --- |
| `ALLOWED_ORIGINS` | Comma-separated origins allowed by CORS |
| `ALLOW_ANY_ORIGIN` | Set `"true"` to allow all origins (development only) |
| `PROXY_TIMEOUT_MS` | Upstream timeout in milliseconds |
| `MAX_REQUEST_BYTES` | Maximum accepted request body size |
| `MAX_RESPONSE_BYTES` | Maximum proxied response size (`0` disables the limit) |
| `PROXY_ROUTE_PATH` | Worker route, defaults to `/proxy` |

The worker blocks private and reserved target hosts (SSRF protection) and filters hop-by-hop headers.

## Scripts

Root project:

```bash
npm run dev      # Vite dev server
npm run build    # production build into dist/
npm run preview  # preview the production build
npm run lint     # ESLint
```

Proxy project:

```bash
cd api-tester-proxy
npm run dev      # wrangler dev
npm run deploy   # wrangler deploy
npm test         # Vitest
```

## Project structure

```
API-Tester/
├── src/
│   ├── App.jsx                 # App shell and wiring
│   ├── components/             # Header, Sidebar, RequestTabs, ResponseViewer,
│   │                           # SidePanel, CommandPalette, modals, icons
│   ├── hooks/                  # Request, auth, collections, environment,
│   │                           # history, settings
│   ├── services/apiService.js  # Automatic relay/direct transport, response parsing, tests
│   └── utils/                  # cURL parser, helpers, code generators
├── public/signal.svg
├── netlify/
│   └── functions/relay.mjs     # TLS-capable relay served at /proxy when deployed
├── api-tester-proxy/           # Cloudflare Worker relay, Node TLS relay + tests
│   ├── node-relay.mjs          # Standalone/local relay that can ignore certificate errors
│   └── Dockerfile              # Optional container for hosting node-relay.mjs
└── vite.config.js
```

## Data & privacy

Collections, environment variables, settings, and history are stored only in the browser's `localStorage`. Requests are sent to the URL you enter — through the local Node relay or `/proxy` when it is available, otherwise through the configured relay, otherwise directly from the browser. Relays forward your request headers and body to the target URL and do not store them.

## License

MIT
