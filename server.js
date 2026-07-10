const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');
const { Server } = require('socket.io');
const redis = require('redis');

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

const redisClient = redis.createClient({
  url: process.env.REDIS_URL || 'redis://localhost:6379'
});
redisClient.connect().then(() => console.log('🚀 Redis Connected')).catch(e => console.error('Redis error:', e.message));

const server = http.createServer(async (req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-key, Authorization');
  if (req.method === 'OPTIONS') { res.end(); return; }

  const ADMIN_KEY = process.env.ADMIN_KEY || 'tih-secret-2026';

  if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
    const key = req.headers['x-admin-key'] || parsedUrl.query?.key;
    if (key !== ADMIN_KEY) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Read Only — غير مصرح بالتعديل' }));
      return;
    }
  }

  if (pathname.startsWith('/api/')) {
    const name = pathname.replace('/api/', '').replace(/\/$/, '');
    const handlerPath = path.join(__dirname, 'api', name + '.js');

    if (!fs.existsSync(handlerPath)) {
      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    const publicRoutes = String('performance,payment-webhook,verify-user').split(','); 
    if (!publicRoutes.includes(name)) {
      const authHeader = req.headers['authorization'];
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.statusCode = 401;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Paywall — عذراً، يجب الاشتراك بالباقة لتتمكن من عرض التحليلات الحية والبيانات المتقدمة.' }));
        return;
      }
    }

    try {
      delete require.cache[require.resolve(handlerPath)];
      const handler = require(handlerPath);
      const fn = handler.default || handler;

      req.query = Object.fromEntries(new URLSearchParams(parsedUrl.query));
      res.status = (code) => { res.statusCode = code; return res; };
      
      res.json = async (data) => {
        if (!res.headersSent) {
          res.setHeader('Content-Type', 'application/json');
          if (res.statusCode === 200 && req.method === 'GET') {
            const cacheKey = `cache:${pathname}:${JSON.stringify(req.query)}`;
            await redisClient.setEx(cacheKey, 10, JSON.stringify(data));
          }
          res.end(JSON.stringify(data));
        }
      };
      
      res.send = (data) => { if (!res.headersSent) res.end(data); };
      res.end = (original => function(...args) {
        if (!res.headersSent) return original.apply(res, args);
      })(res.end);

      if (req.method === 'GET') {
        const cacheKey = `cache:${pathname}:${JSON.stringify(req.query)}`;
        const cachedResponse = await redisClient.get(cacheKey);
        if (cachedResponse) {
          res.setHeader('Content-Type', 'application/json');
          res.end(cachedResponse);
          return;
        }
      }

      await fn(req, res);
    } catch (e) {
      console.error('Handler error:', e.message);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: e.message }));
      }
    }
    return;
  }

  let filePath = pathname === '/' ? '/index.html' : pathname;
  filePath = path.join(__dirname, filePath);

  fs.readFile(filePath, (err, data) => {
    if (err) {
      fs.readFile(path.join(__dirname, 'index.html'), (e, d) => {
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

const io = new Server(server, {
  cors: { origin: "*", methods: ["GET"] }
});

io.on('connection', (socket) => {
  socket.on('joinLiveStream', (token) => {
    if (!token) { socket.disconnect(); return; }
    console.log(`🚀 User connected: ${socket.id}`);
  });
});

server.listen(PORT, () => {
  console.log(`TIH Trading Hub running on port ${PORT}`);
});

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

      const mockReq = { method: 'GET', query: Object.fromEntries(new URLSearchParams(parsedUrl.query)), headers: {} };
      const mockRes = {
        headersSent: false,
        statusCode: 200,
        status(c) { this.statusCode = c; return this; },
        setHeader() { return this; },
        json(d) { console.log(`Cron ${apiPath}:`, JSON.stringify(d).slice(0, 100)); },
        end(d) { if (d) console.log(`Cron ${apiPath} end:`, String(d).slice(0, 100)); },
        send(d) { console.log(`Cron ${apiPath} send:`, String(d).slice(0, 100)); },
      };

      fn(mockReq, mockRes).catch(e => console.error(`Cron error ${apiPath}:`, e.message));
    } catch(e) {
      console.error(`Cron load error ${apiPath}:`, e.message);
    }
  }, intervalMs);
}

setTimeout(() => {
  // ✅ صياغة نصية بديلة معزولة ومحمية تمنع سقوط المصفوفات نهائياً وتضمن استقرار السيرفر
  const weekdays = String('1,2,3,4,5').split(',').map(Number); 
  const allDays  = String('0,1,2,3,4,5,6').split(',').map(Number); 

  scheduleJob('/api/alert-indices?action=check', 5*60*1000,  9, 23, weekdays);
  scheduleJob('/api/alert-stocks?action=check',  5*60*1000, 13, 22, weekdays);
  scheduleJob('/api/options-flow?action=flow',   30*60*1000, 13, 22, weekdays);
  scheduleJob('/api/options-flow?action=interpret', 60*60*1000, 14, 22, weekdays);
  scheduleJob('/api/oi-flow?action=check', 15*60*1000, 13, 22, weekdays);
  scheduleJob('/api/performance?action=cron-check', 10*60*1000, 0, 24, allDays);

  console.log('✅ Cron jobs started successfully');
}, 3000);
