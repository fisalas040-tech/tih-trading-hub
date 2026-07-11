const fetch = require('node-fetch');

// ✅ استخدم Token الخاص بك
const TOKEN = 'ZN2Xpz1OArR0dSkPMmuyL2nDp2gk';

module.exports = async (req, res) => {
    const symbol = req.query.symbol || 'SPY';
    
    try {
        console.log(`📊 Options Flow: جلب ${symbol}...`);
        
        // ✅ رابط Tradier الصحيح
        const url = `https://api.tradier.com/v1/markets/options/chains?symbol=${symbol}`;
        
        const response = await fetch(url, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${TOKEN}`,
                'Accept': 'application/json'
            }
        });
        
        console.log(`📊 Status: ${response.status}`);
        
        // ✅ إذا كان الرد غير ناجح
        if (!response.ok) {
            const text = await response.text();
            console.error(`❌ Tradier Error: ${response.status} - ${text}`);
            return res.json({
                ok: false,
                error: `Tradier: ${response.status}`,
                details: text.substring(0, 200)
            });
        }
        
        const data = await response.json();
        
        // ✅ تحقق من وجود بيانات
        if (!data || !data.options) {
            return res.json({
                ok: false,
                error: 'لا توجد بيانات من Tradier'
            });
        }
        
        const calls = data.options.calls || [];
        const puts = data.options.puts || [];
        
        // ✅ حساب الإحصائيات
        const totalCallOI = calls.reduce((s, c) => s + (c.open_interest || 0), 0);
        const totalPutOI = puts.reduce((s, p) => s + (p.open_interest || 0), 0);
        const totalOI = totalCallOI + totalPutOI;
        
        const callPct = totalOI > 0 ? Math.round((totalCallOI / totalOI) * 100) : 50;
        const pcRatio = totalPutOI > 0 ? (totalCallOI / totalPutOI) : 1;
        const sentiment = callPct > 55 ? 'CALL' : callPct < 45 ? 'PUT' : 'NEUTRAL';
        const sentimentAr = sentiment === 'CALL' ? 'صعودي' : sentiment === 'PUT' ? 'هبوطي' : 'محايد';
        
        // ✅ أعلى 3 CALL و PUT
        const topCalls = calls
            .sort((a, b) => (b.open_interest || 0) - (a.open_interest || 0))
            .slice(0, 3)
            .map(c => ({
                strike: c.strike,
                exp: c.expiration_date || '—',
                oi: c.open_interest || 0,
                iv: c.iv ? (c.iv * 100).toFixed(1) + '%' : '—'
            }));
            
        const topPuts = puts
            .sort((a, b) => (b.open_interest || 0) - (a.open_interest || 0))
            .slice(0, 3)
            .map(p => ({
                strike: p.strike,
                exp: p.expiration_date || '—',
                oi: p.open_interest || 0,
                iv: p.iv ? (p.iv * 100).toFixed(1) + '%' : '—'
            }));
        
        // ✅ إرجاع البيانات
        res.json({
            ok: true,
            data: {
                symbol: symbol,
                sentimentSignal: sentiment,
                sentimentAr: sentimentAr,
                pcRatio: pcRatio.toFixed(2),
                callCount: totalCallOI,
                putCount: totalPutOI,
                callPct: callPct,
                topCalls: topCalls,
                topPuts: topPuts,
                source: 'Tradier'
            }
        });
        
    } catch (error) {
        console.error('❌ Options Flow Error:', error.message);
        res.json({
            ok: false,
            error: error.message
        });
    }
};
