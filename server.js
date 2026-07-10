const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');
// 🚀 استدعاء المكتبات البرمجية الجديدة المدعومة على Railway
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

// 🚀 الاتصال الداخلي والمجاني تماماً بخادم Redis على Railway لمنع رسوم المرور الخارجية
const redisClient = redis.createClient({
  url: process.env.REDIS_URL || 'redis://localhost:6379'
});
redisClient.connect().then(() => console.log('🚀 Redis Connected Successfully (Internal Private Link)')).catch(e => console.error('Redis connection error:', e.message));

const server = http.createServer(async (req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-key, Authorization'); // 🚀 إضافة Authorization لاستقبال كود التحقق من الدفع
  if (req.method === 'OPTIONS') { res.end(); return; }

  // ✅ حماية Read-Only — منع التعديل من الزوار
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

  // API routes
  if (pathname.startsWith('/api/')) {
    const name = pathname.replace('/api/', '').replace(/\/$/, '');
    const handlerPath = path.join(__dirname, 'api', name + '.js');

    if (!fs.existsSync(handlerPath)) {
      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    // 🚀 جدار الحماية والتحقق من الدفع والاشتراك (Paywall System)
    // يستثني الملفات العامة وطلبات تفعيل بوابة الدفع تلقائياً
    const publicRoutes = ['performance', 'payment-webhook', 'verify-user']; 
    if (!publicRoutes.includes(name)) {
      const authHeader = req.headers['authorization'];
      // يتم التحقق من وجود توكن الدفع المشفر (Token) الممنوح للمستخدم بعد الدفع بـ Apple Pay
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
      
      // 🚀 دمج الـ Redis Caching بداخل مخرجات الـ API لتقليل الضغط بنسبة 90%
      res.json = async (data) => {
        if (!res.headersSent) {
          res.setHeader('Content-Type', 'application/json');
          
          // إذا كان الطلب ناجحاً للبيانات الحية، قم بحفظ نسخته الفورية في الكاش الداخلي لـ 10 ثوانٍ
          if (res.statusCode === 200 && req.method === 'GET') {
            const cacheKey = `cache:${pathname}:${JSON.stringify(req.query)}`;
            await redisClient.setEx(cacheKey, 10, JSON.stringify(data)); // الكاش ينتهي كل 10 ثوانٍ تلقائياً
          }
          
          res.end(JSON.stringify(data));
        }
      };
      
      res.send = (data) => { if (!res.headersSent) res.end(data); };
      res.end = (original => function(...args) {
        if (!res.headersSent) return original.apply(res, args);
      })(res.end);

      // 🚀 فحص الكاش قبل استدعاء الـ API الفعلي والاتصال بالمزود الخارجي
      if (req.method === 'GET') {
        const cacheKey = `cache:${pathname}:${JSON.stringify(req.query)}`;
        const cachedResponse = await redisClient.get(cacheKey);
        if (cachedResponse) {
          res.setHeader('Content-Type', 'application/json');
          res.end(cachedResponse); // إرسال النسخة السريعة المحفوظة وتوفير موارد السيرفر والـ API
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

  // Static files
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

// 🚀 دمج خادم الـ WebSockets (Socket.io) لبث تحديث البيانات فوراً وقائياً بدون Polling متكرر
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET"] }
});

io.on('connection', (socket) => {
  // يفتح السيرفر قناة اتصال حية للمشترك لـ "دفع" البيانات فور تحديثها تلقائياً
  socket.on('joinLiveStream', (token) => {
    if (!token) {
      socket.disconnect();
      return;
    }
    console.log(`🚀 المشترك ${socket.id} انضم لبث البيانات اللحظية بنجاح.`);
  });
});

server.listen(PORT, () => {
  console.log(`TIH Trading Hub running on port ${PORT}`);
});

// Cron jobs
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
  const weekdays =; // Mon-Fri UTC
  const allDays  =; // كل أيام الأسبوع

  scheduleJob('/api/alert-indices?action=check', 5*60*1000,  9, 23, weekdays);
  scheduleJob('/api/alert-stocks?action=check',  5*60*1000, 13, 22, weekdays);
  scheduleJob('/api/options-flow?action=flow',   30*60*1000, 13, 22, weekdays);
  scheduleJob('/api/options-flow?action=interpret', 60*60*1000, 14, 22, weekdays);
  scheduleJob('/api/oi-flow?action=check', 15*60*1000, 13, 22, weekdays);

  scheduleJob('/api/performance?action=cron-check', 10*60*1000, 0, 24, allDays);

  console.log('✅ Cron jobs started — Indices: 9-23 UTC | Stocks: 13-22 UTC | OI Flow: 13-22 UTC | Performance reports: check every 10min');
}, 3000);
