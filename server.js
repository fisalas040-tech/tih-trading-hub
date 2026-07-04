const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8080;

const server = http.createServer((req, res) => {
    res.json = (data) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(data));
    };

    const url = new URL(req.url, `http://${req.headers.host}`);
    const pathname = url.pathname;
    req.query = Object.fromEntries(url.searchParams);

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

    // الكود الأصلي الحصين والمطهر للمنصة لتشغيل الواجهة الأمامية دون توقف
    const handler = require(path.join(__dirname, 'api', 'index.js'));
    const fn = handler.default || handler;
    if (typeof fn === 'function') {
        return fn(req, res);
    }

    res.writeHead(404);
    res.end();
});

server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
