// Uses the built-in fetch available in Node 18+.
const TOKEN = process.env.TRADIER_TOKEN;

module.exports = async (req, res) => {
    const symbol = String(req.query.symbol || 'SPY').toUpperCase();
    if (!TOKEN) return res.status(503).json({ ok: false, error: 'TRADIER_TOKEN is not configured' });
    if (!/^[A-Z0-9.^=_-]{1,15}$/.test(symbol)) return res.status(400).json({ ok: false, error: 'Invalid symbol' });
    
    try {
        // ✅ 1. جلب تواريخ الانتهاء المتاحة
        const expUrl = `https://api.tradier.com/v1/markets/options/expirations?symbol=${encodeURIComponent(symbol)}`;
        const expRes = await fetch(expUrl, {
            headers: { 'Authorization': `Bearer ${TOKEN}`, 'Accept': 'application/json' }
        });
        const expData = await expRes.json();
        
        // ✅ 2. الحصول على أقرب تاريخ انتهاء
        const expirations = expData?.expirations?.expiration || [];
        if (expirations.length === 0) {
            return res.json({ ok: false, error: 'لا توجد تواريخ انتهاء' });
        }
        
        // ✅ 3. أقرب تاريخ انتهاء (أول واحد)
        const nearestExp = expirations[0];
        console.log(`📊 أقرب تاريخ انتهاء: ${nearestExp}`);
        
        // ✅ 4. جلب Options Chain مع تاريخ الانتهاء
        const url = `https://api.tradier.com/v1/markets/options/chains?symbol=${encodeURIComponent(symbol)}&expiration=${encodeURIComponent(nearestExp)}`;
        const r = await fetch(url, {
            headers: { 'Authorization': `Bearer ${TOKEN}`, 'Accept': 'application/json' }
        });
        
        if (!r.ok) {
            const text = await r.text();
            return res.json({ ok: false, error: `Tradier: ${r.status}`, details: text.substring(0, 200) });
        }
        
        const d = await r.json();
        const calls = d?.options?.calls || [];
        const puts = d?.options?.puts || [];
        
        const totalCall = calls.reduce((s, c) => s + (c.open_interest || 0), 0);
        const totalPut = puts.reduce((s, p) => s + (p.open_interest || 0), 0);
        const pct = totalCall + totalPut > 0 ? Math.round(totalCall / (totalCall + totalPut) * 100) : 50;
        const sentiment = pct > 55 ? 'CALL' : pct < 45 ? 'PUT' : 'NEUTRAL';
        
        res.json({
            ok: true,
            data: {
                symbol,
                expiration: nearestExp,
                sentimentSignal: sentiment,
                sentimentAr: sentiment === 'CALL' ? 'صعودي' : sentiment === 'PUT' ? 'هبوطي' : 'محايد',
                pcRatio: (totalPut > 0 ? (totalCall / totalPut).toFixed(2) : '1.00'),
                callCount: totalCall,
                putCount: totalPut,
                callPct: pct,
                topCalls: calls.sort((a, b) => (b.open_interest || 0) - (a.open_interest || 0)).slice(0, 3).map(c => ({ strike: c.strike, oi: c.open_interest || 0 })),
                topPuts: puts.sort((a, b) => (b.open_interest || 0) - (a.open_interest || 0)).slice(0, 3).map(p => ({ strike: p.strike, oi: p.open_interest || 0 })),
                source: 'Tradier'
            }
        });
        
    } catch (e) {
        res.json({ ok: false, error: e.message });
    }
};
