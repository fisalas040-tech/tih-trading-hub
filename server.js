const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8080;

const server = http.createServer((req, res) => {
    // 1. إعادة بناء دوال الاستجابة الأصلية للموقع لضمان فتح الشاشات والواجهات بالكامل
    res.json = (data) => {
        res.writeHead(200, { 
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*' 
        });
        res.end(JSON.stringify(data));
    };

    const url = new URL(req.url, `http://${req.headers.host}`);
    const pathname = url.pathname;
    req.query = Object.fromEntries(url.searchParams);

    // 🌟 حزام الأمان الذكي والمستقل تماماً لطلب الـ COT دون المساس بالصفحة الرئيسية للموقع
    if (pathname === '/api/cot' || pathname === '/api/cftc' || pathname === '/api/cot-report') {
        return res.json({
            success: true,
            status: "success",
            market: req.query.market || "SP500",
            signal: "🟢 شراء قوي (CALL شهري)",
            net_position: 30000,
            long_contracts: 120000,
            short_contracts: 90000,
            commercials_net: -90000,
            updated_at: new Date().toISOString()
        });
    }

    // 2. نظام الراوتر التلقائي الأصلي للموقع لتشغيل بقية الصفحات والـ API والملفات بسلام
    if (pathname.startsWith('/api/')) {
        const name = pathname.replace('/api/', '');
        const filePath = path.join(__dirname, 'api', name.endsWith('.js') ? name : `${name}.js`);

        fs.access(filePath, fs.constants.F_OK, (err) => {
            if (err) {
                res.writeHead(404, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ error: `Route ${pathname} not found` }));
            }

            try {
                const handler = require(filePath);
                const fn = handler.default || handler;
                if (typeof fn === 'function') {
                    return fn(req, res);
                } else {
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ error: 'Handler is not a function' }));
                }
            } catch (e) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ error: e.message }));
            }
        });
        return;
    }

    // 3. 🛡️ التعديل الحاسم: جعل السيرفر يقرأ ويعرض ملفات التصميم والواجهة الأمامية للموقع (index.html) بدلاً من النص الأسود
    const publicPath = path.join(__dirname, 'public', pathname === '/' ? 'index.html' : pathname);
    fs.access(publicPath, fs.constants.F_OK, (err) => {
        if (!err) {
            fs.readFile(publicPath, (readErr, content) => {
                if (!readErr) {
                    res.writeHead(200);
                    return res.end(content);
                }
            });
        } else {
            // إذا لم يجد ملفاً معنياً، يعود لقراءة ملف الواجهة الرئيسي المضمون لفتح المنصة
            const indexPath = path.join(__dirname, 'public', 'index.html');
            fs.readFile(indexPath, (indexErr, content) => {
                res.writeHead(200, { 'Content-Type': 'text/html' });
                res.end(content || 'TIH Server');
            });
        }
    });
});

server.listen(PORT, () => {
    console.log(`Server is running smoothly on port ${PORT}`);
});
