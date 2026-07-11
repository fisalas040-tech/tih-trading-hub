const fetch = require('node-fetch');
const TOKEN = 'ZN2Xpz1OArR0dSkPMmuyL2nDp2gk';

function gamma(S, K, T, v) {
    try {
        if (T <= 0 || v <= 0) return 0;
        const d1 = (Math.log(S / K) + (0.05 + 0.5 * v * v) * T) / (v * Math.sqrt(T));
        return Math.exp(-0.5 * d1 * d1) / (S * v * Math.sqrt(T) * Math.sqrt(2 * Math.PI)) || 0;
    } catch { return 0; }
}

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
        console.log(`📊 GEX: أقرب تاريخ انتهاء: ${nearestExp}`);
        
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
        if (!spot) return res.json({ ok: false, error: 'لا يوجد سعر' });

        const map = {};
        [...calls, ...puts].forEach(c => {
            const key = c.strike;
            if (!map[key]) map[key] = { strike: c.strike, callGEX: 0, putGEX: 0 };
            const T = 0.05;
            const g = gamma(spot, c.strike, T, c.iv || 0.3);
            const val = (c.open_interest || 0) * g * 100 * spot;
            const type = c.type || 'call';
            if (type === 'call' || type === 'CALL') map[key].callGEX += val;
            else map[key].putGEX += val;
        });

        const strikes = Object.values(map).map(s => ({ ...s, netGEX: s.callGEX - s.putGEX }));
        const totalCall = strikes.reduce((s, x) => s + x.callGEX, 0);
        const totalPut = strikes.reduce((s, x) => s + x.putGEX, 0);

        const callWall = strikes.filter(s => s.strike > spot).sort((a, b) => b.callGEX - a.callGEX)[0];
        const putWall = strikes.filter(s => s.strike < spot).sort((a, b) => b.putGEX - a.putGEX)[0];

        let hvl = null;
        const sorted = [...strikes].sort((a, b) => a.strike - b.strike);
        for (let j = 1; j < sorted.length; j++) {
            if (sorted[j - 1].netGEX < 0 && sorted[j].netGEX >= 0) { hvl = sorted[j].strike; break; }
        }
        if (!hvl) hvl = strikes.reduce((p, c) => Math.abs(c.netGEX) < Math.abs(p.netGEX) ? c : p).strike;

        const top = [...strikes].sort((a, b) => Math.abs(b.netGEX) - Math.abs(a.netGEX)).slice(0, 20).sort((a, b) => b.strike - a.strike);

        res.json({
            ok: true,
            data: {
                symbol,
                spot,
                expiration: nearestExp,
                totalCallGEX: totalCall,
                totalPutGEX: totalPut,
                totalNetGEX: totalCall - totalPut,
                callWall: callWall?.strike || null,
                putWall: putWall?.strike || null,
                hvl,
                aboveHVL: spot > hvl,
                strikes: top,
                source: 'Tradier',
                isLongGamma: totalCall > totalPut
            }
        });
    } catch (e) {
        res.json({ ok: false, error: e.message });
    }
};
