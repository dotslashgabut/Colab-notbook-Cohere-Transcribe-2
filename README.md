# Cohere Transcribe 2 (Nano & 2B) — Google Colab Edition

| | |
|:-:|:-:|
| [![Open In Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/dotslashgabut/Colab-notbook-Cohere-Transcribe-2/blob/main/Cohere_Transcribe_2_Colab.ipynb) | [![Open In Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/dotslashgabut/Colab-notbook-Cohere-Transcribe-2/blob/main/Cohere_Transcribe_2_Colab_v10.ipynb.ipynb) |
| ![Cohere Transcribe 2 Colab Web UI](pic.png) | ![Cohere Transcribe 2 Colab Web UI](pic_v10.png) |

## Included Files
- `Cohere_Transcribe_2_Colab_v10.ipynb` — Google Colab notebook with fixed Cohere Transcribe 2 word timestamps (`return_word_timestamp_logits` / `return_alignment_logits` + official `processor.align_word_timestamps(...)` signature + encoder fallback), `response_format=lrc` / `lrc_line`, and word-by-word playback UI.
- `cohere_local_api_sample.html` — Standalone API client. Open it from any local server/port or from `file://`, point it at an API URL, and transcribe or force-align audio. See "Sample client" below.
- `local-client/public/index.html` — Colab/Node Proxy Web UI (the same UI is embedded in the notebook and served at `<tunnel-url>/sample`) with word-by-word playback controls (Play/Pause, Prev/Next word, speed selector, loop word, auto-scroll, diagnostics) and Enhanced/Standard LRC preview, copy, and export.
- `local-client/public/cohere_local_api_sample.html` — Same sample client, copied here so the proxy can serve it at `http://127.0.0.1:3000/cohere_local_api_sample.html` (no CORS involved).
- `local-client/server.js`, `local-client/vite.config.js`, `local-client/package.json` — Local proxy server (`3000–3XXX`) that avoids browser CORS issues and keeps `COLAB_API_KEY` out of the browser. `server.js` now sends CORS headers for local origins (see below).

## Quick Start
1. Open `Cohere_Transcribe_2_Colab_v10.ipynb` in Google Colab (T4 GPU recommended).
2. Run Cells 1 → 5 and copy the `https://*.trycloudflare.com` URL printed by Cell 5. The URL changes every time Cell 5 runs.
3. Either:
   - open `<tunnel-url>/sample` directly, or
   - in `local-client/`, copy `.env.example` to `.env`, set `COLAB_API_URL` (and `COLAB_API_KEY` if you set `API_KEY` in the notebook), then run `npm install` and `npm start`. The log prints the port it bound to (3000, or 3001+ if 3000 is busy).

## Line and word controls (notebook UI / `index.html`)
Above the word chips there is a **Lines** row that controls how words are grouped. The same grouping is used for the word chips, `.SRT`, `.TTML` and `.LRC` exports.
- **Line pause** (slider) and **Max words/line** split lines live.
- **Break at . ! ?** (on by default, as the LRC export always did) and **Break at , ; :** start a new line after a word ending in that punctuation. They need **Punctuation** enabled when you transcribe; a hint appears if the result has none.
- **Word timestamps** (on by default) shows or hides the time under each word chip. **Line timestamps** shows a clickable start time before each line.
- The row shows `N words · N lines`. The Forced Align reference box shows its own `N lines · N words`.
- Long silences add a paragraph gap. In Forced Align mode your own line breaks are kept. Settings are remembered in the browser.

## Which URL to enter in the sample client
| You are connecting to | API Base URL |
| --- | --- |
| Colab tunnel directly | `https://xxxx.trycloudflare.com` (no `/api`) |
| Local Node proxy | `http://127.0.0.1:3000/api` (use the port from the `npm start` log) |

- The proxy exposes the Colab API under `/api/*`. If you enter the proxy address without `/api`, the sample detects it, retries with `/api`, and saves the corrected URL.
- Through the proxy, leave the API Key field blank; the proxy adds the key from `.env`.
- Directly to the tunnel, fill in the API Key only if `API_KEY` is set in the notebook. It is sent as `X-API-Key`.

## Sample client (`cohere_local_api_sample.html`)
- **Connection:** API Base URL and optional API Key fields. Both are remembered in `localStorage`. A scheme-less entry such as `192.168.1.20:9000` is accepted.
- **Health status:** The v10 server returns `status: "ok"`, which the page treats as connected. If the server is up but no model is loaded, it shows "Connected · no model loaded"; use **Switch** to load one. The health check waits up to 12 seconds, and a failure shows the reason in a toast and in the status tooltip.
- **Line breaks and counts:** The transcript is shown as lines of word chips. **Line Pause** (slider) and **Max Words / Line** re-split the lines live and also drive the exports. Long silences become paragraph gaps. **Break at .** and **Break at ,** start a new line after a word ending in `. ! ?` or `, ; :` (needs Punctuation enabled when you transcribe). In Forced Align mode your own line breaks and blank-line stanza breaks are kept. **Line timestamps** (checkbox) adds a clickable start time before each line. The line and word counts appear above the transcript and under the export buttons, and the align textarea shows its own line and word counts. Settings are remembered.
- **Word blocks:** Each word is a chip, like in the Colab UI. Tick **Word timestamps** to show `mm:ss.s–mm:ss.s` under each word (off by default, remembered).
- **Playback highlight:** The active word follows the audio on every animation frame and stays lit briefly across short gaps, so short words are not skipped. Click a word to seek to it.
- **cURL preview:** Includes the `X-API-Key` header when a key is set.
- **Abort:** The v10 server has no `/abort` endpoint, so Abort cancels the request in the browser only. The Colab job may keep running until it finishes.

## CORS: which apps can call the API
**Direct to the tunnel** — set `CORS_MODE` in the notebook's config cell:
- `local_all_ports` (default): `http://localhost:<any port>` and `http://127.0.0.1:<any port>`.
- `ports_3000_3999`: only ports 3000–3999.
- `allow_all_no_creds`: any origin.
- Other origins (LAN IP, real domain): add them to `EXTRA_ALLOWED_ORIGINS`, comma-separated, e.g. `http://192.168.1.50:8600`.
- Opening the HTML straight from disk (`file://`): set `ALLOW_FILE_ORIGIN = True`.

**Through the local proxy** — `server.js` echoes the request's origin for `localhost` / `127.0.0.1` on any port, and for `file://`, and answers preflight requests. The proxy listens on `127.0.0.1` only. Setting `HOST=0.0.0.0` exposes it to your network without authentication, so anyone there could use your Colab session.

## Troubleshooting
- **"API Offline (retry)":** Hover the status pill or read the toast.
  - *Timed out* — the Colab runtime or tunnel is not running, or the tunnel URL changed. Re-run Cell 5 and use the new URL.
  - *Not the API (non-JSON)* — you reached a web server that is not the API. For the proxy, use `…/api`.
  - *Network or CORS error* — wrong URL, server down, or your page's origin is not allowed (see CORS above).
- **CORS error with `Access-Control-Allow-Origin` set to `http://127.0.0.1` (no port):** another or older process is answering on that port. Stop anything on port 3000, replace `server.js`, restart `npm start`, and check with `curl -si -H "Origin: http://127.0.0.1:8000" http://127.0.0.1:3000/api/health | grep -i access-control`.
- **"Loading Model..." forever:** you are running an older copy of the sample that expects `status: "ready"`. Use the version in this bundle.
- **After replacing a file,** hard-refresh the browser (Ctrl+F5).
