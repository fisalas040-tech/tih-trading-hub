const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;

// Admin key comes from the environment only. There is deliberately no
// fallback value: when ADMIN_KEY is unset, every admin action fails closed.
const ADMIN_KEY = process.env.ADMIN_KEY || '';

function isAdmin(req) {
  if (!ADMIN_KEY) return false;
  const provided = req.headers['x-admin-key'];
  if (typeof provided !== 'string' || provided.length !== ADMIN_KEY.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(ADMIN_KEY));
}

// Routes/actions that send messages, trigger scans, or spend paid API quota.
// They must never be triggerable by an anonymous visitor, even with GET.
const ADMIN_ROUTES = new Set([
  'bot',
  'report',
  'weekly-report',
  'performance',
  'test-tradier',
  'ai-insight', // a library module, not an HTTP handler
]);
const ADMIN_ACTIONS = new Set(['check', 'test', 'send', 'cron-check', 'interpret']);

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

// Simple in-memory rate limit for API routes (per client address).
const RATE_LIMIT = 600; // requests per minute
const rateBuckets = new Map();
function rateLimited(req) {
  const ip = req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now - bucket.start >= 60_000) {
    rateBuckets.set(ip, { start: now, count: 1 });
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_LIMIT;
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  let parsedUrl;
  let pathname;
  try {
    parsedUrl = new URL(req.url, 'http://localhost');
    pathname = decodeURIComponent(parsedUrl.pathname || '/');
  } catch {
    return sendJson(res, 400, { error: 'Bad request' });
  }
  const query = Object.fromEntries(parsedUrl.searchParams);

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');

  // Same-origin by default. Set ALLOWED_ORIGIN to allow one cross-origin site.
  const allowedOrigin = process.env.ALLOWED_ORIGIN;
  if (allowedOrigin && req.headers.origin === allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-key');
  }
  if (req.method === 'OPTIONS') { res.end(); return; }

  // Mutating methods always require the admin key (header only, never query,
  // so the key does not end up in logs or browser history).
  if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method) && !isAdmin(req)) {
    return sendJson(res, 403, { error: 'Forbidden' });
  }

  // API routes
  if (pathname.startsWith('/api/')) {
    if (rateLimited(req)) return sendJson(res, 429, { error: 'Too many requests' });

    const name = pathname.replace('/api/', '').replace(/\/$/, '');
    // Strict allowlist shape prevents path traversal into arbitrary files.
    if (!/^[a-z0-9-]+$/.test(name)) return sendJson(res, 404, { error: 'Not found' });

    const action = String(query.action || '');
    if ((ADMIN_ROUTES.has(name) || ADMIN_ACTIONS.has(action)) && !isAdmin(req)) {
      return sendJson(res, 403, { error: 'Forbidden' });
    }

    const handlerPath = path.join(ROOT, 'api', name + '.js');
    if (!fs.existsSync(handlerPath)) return sendJson(res, 404, { error: 'Not found' });

    try {
      const handler = require(handlerPath);
      const fn = handler.default || handler;
      if (typeof fn !== 'function') return sendJson(res, 404, { error: 'Not found' });

      req.query = query;

      res.status = (code) => { res.statusCode = code; return res; };
      res.json = (data) => {
        if (!res.headersSent) {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(data));
        }
      };
      res.send = (data) => { if (!res.headersSent) res.end(data); };
      const originalEnd = res.end.bind(res);
      res.end = (...args) => { if (!res.headersSent) return originalEnd(...args); };

      await fn(req, res);
    } catch (e) {
      console.error('Handler error:', e.message);
      if (!res.headersSent) sendJson(res, 500, { error: 'Internal server error' });
    }
    return;
  }

  // Static files: resolve inside the project root and never serve source,
  // configuration, or dotfiles.
  const BLOCKED = new Set(['/server.js', '/package.json', '/package-lock.json', '/Procfile']);
  if (BLOCKED.has(pathname) || pathname.split('/').some((part) => part.startsWith('.'))) {
    return sendJson(res, 404, { error: 'Not found' });
  }

  const requested = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.resolve(ROOT, '.' + requested);
  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
    return sendJson(res, 404, { error: 'Not found' });
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      fs.readFile(path.join(ROOT, 'index.html'), (e, d) => {
        if (e) { res.statusCode = 404; res.end('Not found'); return; }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(d);
      });
      return;
    }
    const ext = path.extname(filePath);
    res.setHeader('Content-Type', mime[ext] || 'text/plain');
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`TIH Trading Hub running on port ${PORT}`);
  if (!ADMIN_KEY) {
    console.warn('WARNING: ADMIN_KEY is not set; admin actions are disabled.');
  }
});

// Cron jobs run in-process and call handlers directly, so they do not need
// (and must not expose) an HTTP endpoint an outsider can trigger.
function scheduleJob(apiPath, intervalMs, startHour, endHour, days) {
  setInterval(() => {
    const now = new Date();
    const day = now.getUTCDay();
    const hour = now.getUTCHours();
    if (!days.includes(day) || hour < startHour || hour >= endHour) return;

    const parsedUrl = new URL(apiPath, 'http://localhost');
    const name = parsedUrl.pathname.replace('/api/', '').replace(/\/$/, '');
    if (!/^[a-z0-9-]+$/.test(name)) return;
    const handlerPath = path.join(ROOT, 'api', name + '.js');
    if (!fs.existsSync(handlerPath)) return;

    try {
      const handler = require(handlerPath);
      const fn = handler.default || handler;
      if (typeof fn !== 'function') return;

      const mockReq = {
        method: 'GET',
        query: Object.fromEntries(parsedUrl.searchParams),
        headers: {},
        internalCron: true,
      };
      const mockRes = {
        headersSent: false,
        statusCode: 200,
        status(c) { this.statusCode = c; return this; },
        setHeader() { return this; },
        json(d) { console.log(`Cron ${apiPath}:`, JSON.stringify(d).slice(0, 100)); },
        end(d) { if (d) console.log(`Cron ${apiPath} end:`, String(d).slice(0, 100)); },
        send(d) { console.log(`Cron ${apiPath} send:`, String(d).slice(0, 100)); },
      };

      fn(mockReq, mockRes).catch((e) => console.error(`Cron error ${apiPath}:`, e.message));
    } catch (e) {
      console.error(`Cron load error ${apiPath}:`, e.message);
    }
  }, intervalMs);
}

setTimeout(() => {
  const weekdays = [1, 2, 3, 4, 5]; // Mon-Fri UTC

  scheduleJob('/api/alert-indices?action=check', 5 * 60 * 1000, 9, 23, weekdays);
  scheduleJob('/api/alert-stocks?action=check', 5 * 60 * 1000, 13, 22, weekdays);
  scheduleJob('/api/options-flow?action=flow', 30 * 60 * 1000, 13, 22, weekdays);
  scheduleJob('/api/options-flow?action=interpret', 60 * 60 * 1000, 14, 22, weekdays);
  scheduleJob('/api/oi-flow?action=check', 15 * 60 * 1000, 13, 22, weekdays);

  // NOTE: the performance report cron is intentionally not scheduled.
  // api/performance.js previously generated reports from placeholder data;
  // re-enable it only once it reads real, recorded performance.

  console.log('Cron jobs started — Indices: 9-23 UTC | Stocks: 13-22 UTC | OI Flow: 13-22 UTC');
}, 3000);
