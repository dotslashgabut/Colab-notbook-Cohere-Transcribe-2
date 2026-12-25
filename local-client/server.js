import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Minimal zero-dependency .env loader (does not overwrite existing env vars)
function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadDotEnv(path.join(__dirname, '.env'));

const HOST = process.env.HOST || '127.0.0.1';
const BASE_PORT = Number(process.env.PORT || 3000);
const AUTO_PORT = String(process.env.AUTO_PORT ?? 'true').toLowerCase() !== 'false';
const REQUEST_TIMEOUT_MS = Number(process.env.REQUEST_TIMEOUT_MS || 300000); // 5 min for long audio
const API_KEY = (process.env.COLAB_API_KEY || '').trim();

let upstreamBase = normalizeUrl(process.env.COLAB_API_URL || '');

function normalizeUrl(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  const parsed = new URL(s);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Upstream URL must start with http:// or https://');
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

const app = express();

// CORS: allow localhost, file://, and optional origins listed in EXTRA_ALLOWED_ORIGINS (.env)
const LOCAL_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const EXTRA_ALLOWED_ORIGINS = new Set(
  String(process.env.EXTRA_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && (origin === 'null' || LOCAL_ORIGIN_RE.test(origin) || EXTRA_ALLOWED_ORIGINS.has(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || '*');
    res.setHeader('Access-Control-Expose-Headers', '*');
    res.setHeader('Access-Control-Max-Age', '86400');
    // Required by Chrome/Edge when a public HTTPS page calls http://127.0.0.1
    if (req.headers['access-control-request-private-network'] === 'true') {
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
      res.setHeader('Vary', 'Origin, Access-Control-Request-Private-Network');
    }
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});

// Local proxy status & runtime target switcher (useful when Cloudflare quick tunnel URL rotates)
app.get('/proxy-status', (_req, res) => {
  res.json({
    upstream: upstreamBase,
    hasApiKey: Boolean(API_KEY),
    host: HOST,
    port: activePort,
    isColabDevProxy: upstreamBase.includes('.colab.dev'),
  });
});

app.post('/proxy-target', express.json(), (req, res) => {
  // Guard: local client only
  const ip = req.socket.remoteAddress || '';
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)) {
    return res.status(403).json({ error: 'Updating proxy target is restricted to localhost.' });
  }
  try {
    const next = normalizeUrl(req.body?.upstream || '');
    if (!next) return res.status(400).json({ error: 'Missing upstream URL.' });
    upstreamBase = next;
    console.log(`[proxy] Upstream updated -> ${upstreamBase}`);
    return res.json({ upstream: upstreamBase });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// Reverse proxy /api/* -> ${upstreamBase}/*
// Registered BEFORE any body parser so multipart/form-data audio uploads stream intact.
app.use('/api', async (req, res) => {
  if (!upstreamBase) {
    return res.status(503).json({
      error: 'COLAB_API_URL is not configured yet.',
      hint: 'Set COLAB_API_URL in .env or paste your https://*.trycloudflare.com URL in the UI and click "Apply Proxy Target".',
    });
  }

  const targetUrl = `${upstreamBase}${req.url}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const hasBody = !['GET', 'HEAD'].includes(req.method);
    const headers = {};

    for (const [k, v] of Object.entries(req.headers)) {
      const lower = k.toLowerCase();
      if (['host', 'connection', 'content-length', 'transfer-encoding', 'origin', 'referer'].includes(lower)) {
        continue;
      }
      if (v !== undefined) headers[k] = Array.isArray(v) ? v.join(', ') : v;
    }

    // Inject API key from server .env so it stays out of browser HTML
    if (API_KEY) {
      headers['X-API-Key'] = API_KEY;
    }

    const fetchOpts = {
      method: req.method,
      headers,
      redirect: 'manual', // Catch Google login redirects (302) instead of returning login HTML
      signal: controller.signal,
    };

    if (hasBody) {
      // Stream raw request body straight through (preserves multipart boundaries & handles large audio)
      fetchOpts.body = req;
      fetchOpts.duplex = 'half';
    }

    const upstreamRes = await fetch(targetUrl, fetchOpts);

    // Detect login wall redirects from *.colab.dev proxy addresses
    if ([301, 302, 303, 307, 308].includes(upstreamRes.status)) {
      const loc = upstreamRes.headers.get('location') || '';
      if (loc.includes('accounts.google.com') || loc.includes('login')) {
        return res.status(502).json({
          error: 'Colab endpoint redirected to a Google login page.',
          status: upstreamRes.status,
          location: loc,
          hint: 'Browser-authenticated *.colab.dev URLs cannot be called cleanly via API proxy. Run Cell 5 in Cohere_Transcribe_2_Colab_v9.ipynb and use the https://*.trycloudflare.com URL instead.',
        });
      }
      return res.status(upstreamRes.status).json({
        error: `Upstream redirected (${upstreamRes.status}). Check trailing slashes or tunnel URL.`,
        location: loc,
      });
    }

    res.status(upstreamRes.status);
    const passHeaders = ['content-type', 'content-disposition', 'cache-control'];
    for (const h of passHeaders) {
      const val = upstreamRes.headers.get(h);
      if (val) res.setHeader(h, val);
    }

    const buf = Buffer.from(await upstreamRes.arrayBuffer());
    return res.send(buf);
  } catch (err) {
    const isTimeout = err.name === 'AbortError';
    return res.status(isTimeout ? 504 : 502).json({
      error: isTimeout ? 'Upstream Colab request timed out.' : 'Failed to reach Colab API.',
      detail: err.message,
      target: targetUrl,
      hint: 'Verify the Colab runtime is still running and the tunnel URL is current.',
    });
  } finally {
    clearTimeout(timer);
  }
});

// Serve static HTML UI
const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir));

let activePort = BASE_PORT;

function listenOnPort(port) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer(app);
    srv.once('error', reject);
    srv.listen(port, HOST, () => resolve(srv));
  });
}

async function start() {
  const maxPort = AUTO_PORT ? Math.min(BASE_PORT + 99, 3999) : BASE_PORT;
  for (let p = BASE_PORT; p <= maxPort; p++) {
    try {
      await listenOnPort(p);
      activePort = p;
      console.log(`Cohere Transcribe 2 local client running at http://${HOST}:${p}`);
      console.log(`Proxying /api/* -> ${upstreamBase || '(not set — configure .env or UI)'}`);
      return;
    } catch (err) {
      if (err.code === 'EADDRINUSE' && p < maxPort) {
        continue;
      }
      console.error(`Failed to bind ${HOST}:${p}:`, err.message);
      process.exit(1);
    }
  }
}

start();
