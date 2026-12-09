# SIGNAL — HTTP Workbench

A keyboard-driven API client with a deliberately sharp, terminal-inspired interface. Send requests through a local Cloudflare Worker proxy or straight from the browser, inspect the wire, run assertions, and generate client code.

![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-7-646cff?logo=vite&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-f38020?logo=cloudflare&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-9dff4f)

## Features

- **Full request editor** — method, URL, query params, headers, JSON / raw / form-data bodies, and file uploads.
- **Three auth modes** — Bearer, Basic, and API key, generated at send time with environment variables resolved.
- **cURL import that survives real terminals** — paste commands copied from bash, PowerShell, cmd, or browser DevTools. Stray `^` and backtick continuations are cleaned up automatically.
- **Proxy or direct routing** — forward through the bundled Cloudflare Worker to bypass CORS, or call the API directly. Optional automatic fallback when the worker is unreachable.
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

### Start the proxy (optional but recommended)

```bash
cd api-tester-proxy
npm install
npm run dev
```

The worker listens on `http://127.0.0.1:8787/proxy`, which is the default proxy endpoint. The app falls back to direct browser requests if the worker is unreachable (configurable in **Environment → Network**).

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

Set `VITE_PROXY_URL` at build time to point at a deployed worker:

```bash
VITE_PROXY_URL=https://your-worker.workers.dev/proxy npm run build
```

The endpoint, proxy/direct routing, redirect behavior, and direct fallback can also be changed at runtime in **Environment → Network**.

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
│   ├── services/apiService.js  # Proxy/direct transport, response parsing, tests
│   └── utils/                  # cURL parser, helpers, code generators
├── public/signal.svg
├── api-tester-proxy/           # Cloudflare Worker proxy + tests
└── vite.config.js
```

## Data & privacy

Collections, environment variables, settings, and history are stored only in the browser's `localStorage`. Requests are sent to the URL you enter, either directly or through the proxy worker you configure.

## License

MIT
