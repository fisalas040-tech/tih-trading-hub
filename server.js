const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const PORT = process.env.PORT || 3000;

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

const ADMIN_KEY = process.env.ADMIN_KEY || 'tih-secret-2026';

const server = http.createServer(async (req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-key');

  if (req.method === 'OPTIONS') {
    res.end();
    return;
  }

  // ✅ حماية Read-Only — منع التعديل من الزوار
  if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
    const key = req.headers['x-admin-key'] || parsedUrl.query?.key;
    if (key !== ADMIN_KEY) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Read Only — غير مصرح بالتعديل' }));
      return;
    }
  }

  // ✅ API routes
  if (pathname.startsWith('/api/')) {
    const name = pathname.replace('/api/', '').replace(/\/$/, '');
    const handlerPath = path.join(__dirname, 'api', name + '.js');

    if (!fs.existsSync(handlerPath)) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    try {
      delete require.cache[require.resolve(handlerPath)];
      const handler = require(handlerPath);
      const fn = handler.default || handler;

      req.query = Object.fromEntries(new URLSearchParams(parsedUrl.query));

      // ✅ إضافة دوال مساعدة للـ Response
      res.status = (code) => {
        res.statusCode = code;
        return res;
      };
      res.json = (data) => {
        if (!res.headersSent) {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(data));
        }
      };
      res.send = (data) => {
        if (!res.headersSent) res.end(data);
      };

      // ✅ تنفيذ الـ Handler
      await fn(req, res);

    } catch (e) {
      console.error('Handler error:', e.message, e.stack);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: e.message }));
      }
    }
    return;
  }

  // ✅ Static files
  let filePath = pathname === '/' ? '/index.html' : pathname;
  filePath = path.join(__dirname, filePath);

  fs.readFile(filePath, (err, data) => {
    if (err) {
      fs.readFile(path.join(__dirname, 'index.html'), (e, d) => {
        if (e) {
          res.statusCode = 404;
          res.end('Not found');
          return;
        }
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
  console.log(`✅ TIH Trading Hub running on port ${PORT}`);
});

// ============================================
// ✅ Cron Jobs — مجدول المهام
// ============================================

function scheduleJob(apiPath, intervalMs, startHour, endHour, days) {
  setInterval(() => {
    const now = new Date();
    const day = now.getUTCDay();
    const hour = now.getUTCHours();
    if (!days.includes(day) || hour < startHour || hour >= endHour) return;

    const parsedUrl = url.parse(apiPath, true);
    const pathname = parsedUrl.pathname;
    const name = pathname.replace('/api/', '').replace(/\/$/, '');
    const handlerPath = path.join(__dirname, 'api', name + '.js');
    if (!fs.existsSync(handlerPath)) return;

    try {
      delete require.cache[require.resolve(handlerPath)];
      const handler = require(handlerPath);
      const fn = handler.default || handler;

      const mockReq = {
        method: 'GET',
        query: Object.fromEntries(new URLSearchParams(parsedUrl.query)),
        headers: {}
      };
      const mockRes = {
        headersSent: false,
        statusCode: 200,
        status(c) { this.statusCode = c; return this; },
        setHeader() { return this; },
        json(d) { console.log(`📊 Cron ${apiPath}:`, JSON.stringify(d).slice(0, 200)); },
        end(d) { if (d) console.log(`📊 Cron ${apiPath} end:`, String(d).slice(0, 200)); },
        send(d) { console.log(`📊 Cron ${apiPath} send:`, String(d).slice(0, 200)); },
      };

      fn(mockReq, mockRes).catch(e => console.error(`❌ Cron error ${apiPath}:`, e.message));
    } catch(e) {
      console.error(`❌ Cron load error ${apiPath}:`, e.message);
    }
  }, intervalMs);
}

// ============================================
// ✅ تشغيل المجدول بعد 3 ثوانٍ
// ============================================

setTimeout(() => {
  const weekdays = [1, 2, 3, 4, 5]; // Mon-Fri UTC
  const allDays = [0, 1, 2, 3, 4, 5, 6]; // كل أيام الأسبوع

  scheduleJob('/api/alert-indices?action=check', 5 * 60 * 1000, 9, 23, weekdays);
  scheduleJob('/api/alert-stocks?action=check', 5 * 60 * 1000, 13, 22, weekdays);
  scheduleJob('/api/options-flow?action=flow', 30 * 60 * 1000, 13, 22, weekdays);
  scheduleJob('/api/options-flow?action=interpret', 60 * 60 * 1000, 14, 22, weekdays);
  scheduleJob('/api/oi-flow?action=check', 15 * 60 * 1000, 13, 22, weekdays);

  // ✅ تقارير الأداء — فحص كل 10 دقائق طول اليوم
  scheduleJob('/api/performance?action=cron-check', 10 * 60 * 1000, 0, 24, allDays);

  console.log('✅ Cron jobs started');
  console.log('   📊 Indices: 9-23 UTC');
  console.log('   📊 Stocks: 13-22 UTC');
  console.log('   📊 OI Flow: 13-22 UTC');
  console.log('   📊 Performance: every 10min');

}, 3000);
