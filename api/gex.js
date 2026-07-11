// api/gex.js
const fetch = require('node-fetch');

const TRADIER_TOKEN = process.env.TRADIER_TOKEN || 'ZN2Xpz1OArR0dSkPMmuyL2nDp2gk';

function calcGamma(S, K, T, iv) {
    try {
        if (T <= 0 || iv <= 0) return 0;
        const d1 = (Math.log(S / K) + (0.05 + 0.5 * iv * iv) * T) / (iv * Math.sqrt(T));
        const nd1 = Math.exp(-0.5 * d1 * d1) / Math.sqrt(2 * Math.PI);
        return nd1 / (S * iv * Math.sqrt(T)) || 0;
    } catch { return 0; }
}

module.exports = async (req, res) => {
    const symbol = (req.query.symbol || 'SPY').toUpperCase();

    try {
        console.log(`📊 GEX: ${symbol}`);

        const response = await fetch(`https://api.tradier.com/v1/markets/options/chains?symbol=${symbol}`, {
            headers: {
                'Authorization': `Bearer ${TRADIER_TOKEN}`,
                'Accept': 'application/json',
                'User-Agent': 'TIH-Trading-Hub/2.0'
            }
        });

        if (!response.ok) {
            return res.json({ ok: false, error: `HTTP ${response.status}` });
        }

        const data = await response.json();
        const calls = data?.options?.calls || [];
        const puts = data?.options?.puts || [];

        let spot = 0;
        if (calls.length > 0) spot = calls.sort((a, b) => Math.abs(a.strike))[0]?.strike || 0;
        if (spot === 0 && puts.length > 0) spot = puts.sort((a, b) => Math.abs(a.strike))[0]?.strike || 0;

        const gexMap = {};
        [...calls, ...puts].forEach(c => {
            const key = c.strike;
            if (!gexMap[key]) gexMap[key] = { strike: c.strike, callGEX: 0, putGEX: 0 };
            const T = 0.05;
            const gamma = calcGamma(spot, c.strike, T, c.iv || 0.3);
            const val = (c.open_interest || 0) * gamma * 100 * spot;
            const type = c.type || 'call';
            if (type === 'call' || type === 'CALL') gexMap[key].callGEX += val;
            else gexMap[key].putGEX += val;
        });

        const strikes = Object.values(gexMap).map(s => ({ ...s, netGEX: s.callGEX - s.putGEX }));
        const totalCallGEX = strikes.reduce((s, x) => s + x.callGEX, 0);
        const totalPutGEX = strikes.reduce((s, x) => s + x.putGEX, 0);
        const totalNetGEX = totalCallGEX - totalPutGEX;

        const callWall = strikes.filter(s => s.strike > spot).sort((a, b) => b.callGEX - a.callGEX)[0];
        const putWall = strikes.filter(s => s.strike < spot).sort((a, b) => b.putGEX - a.putGEX)[0];

        let hvl = null;
        for (let j = 1; j < strikes.length; j++) {
            if (strikes[j - 1].netGEX < 0 && strikes[j].netGEX >= 0) {
                hvl = strikes[j].strike;
                break;
            }
        }
        if (!hvl) hvl = strikes.reduce((p, c) => Math.abs(c.netGEX) < Math.abs(p.netGEX) ? c : p).strike;

        const topStrikes = [...strikes]
            .sort((a, b) => Math.abs(b.netGEX) - Math.abs(a.netGEX))
            .slice(0, 20)
            .sort((a, b) => b.strike - a.strike);

        res.json({
            ok: true,
            data: {
                symbol,
                spot,
                totalCallGEX,
                totalPutGEX,
                totalNetGEX,
                callWall: callWall?.strike || null,
                putWall: putWall?.strike || null,
                hvl,
                aboveHVL: spot > hvl,
                strikes: topStrikes,
                source: 'Tradier',
                isLongGamma: totalNetGEX > 0
            }
        });

    } catch (error) {
        res.json({ ok: false, error: error.message });
    }
};
