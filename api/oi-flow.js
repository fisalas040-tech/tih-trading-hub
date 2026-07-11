const fetch = require('node-fetch');
const TOKEN = 'ZN2Xpz1OArR0dSkPMmuyL2nDp2gk';

module.exports = async (req, res) => {
    const symbol = req.query.symbol || 'SPY';
    try {
        // ✅ 1. جلب تواريخ الانتهاء
        const expUrl = `https://api.tradier.com/v1/markets/options/expirations?symbol=${symbol}`;
        const expRes = await fetch(expUrl, {
            headers: { 'Authorization': `Bearer ${TOKEN}`, 'Accept': 'application/json' }
        });
        const expData = await expRes.json();
        const expirations = expData?.expirations?.expiration || [];
        if (expirations.length === 0) {
            return res.json({ ok: false, error: 'لا توجد تواريخ انتهاء' });
        }
        const nearestExp = expirations[0];
        console.log(`📊 OI Flow: أقرب تاريخ انتهاء: ${nearestExp}`);
        
        // ✅ 2. جلب Options Chain مع تاريخ الانتهاء
        const url = `https://api.tradier.com/v1/markets/options/chains?symbol=${symbol}&expiration=${nearestExp}`;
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

        let spot = 0;
        if (calls.length) spot = calls[0]?.strike || 0;
        if (!spot && puts.length) spot = puts[0]?.strike || 0;

        const strikes = [...calls, ...puts].map(c => ({
            strike: c.strike,
            type: (c.type === 'call' || c.option_type === 'call') ? 'call' : 'put',
            oi: c.open_interest || 0
        }));
        strikes.sort((a, b) => b.oi - a.oi);
        const top = strikes.slice(0, 30).sort((a, b) => b.strike - a.strike);

        res.json({ ok: true, data: { symbol, spot, expiration: nearestExp, strikes: top, source: 'Tradier' } });
    } catch (e) {
        res.json({ ok: false, error: e.message });
    }
};
