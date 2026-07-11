// api/options-flow.js
const fetch = require('node-fetch');

const TRADIER_TOKEN = process.env.TRADIER_TOKEN || 'ZN2Xpz1OArR0dSkPMmuyL2nDp2gk';

module.exports = async (req, res) => {
    const symbol = (req.query.symbol || 'SPY').toUpperCase();

    try {
        console.log(`📊 Options Flow: ${symbol}`);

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

        const totalCallOI = calls.reduce((s, c) => s + (c.open_interest || 0), 0);
        const totalPutOI = puts.reduce((s, p) => s + (p.open_interest || 0), 0);
        const totalOI = totalCallOI + totalPutOI;

        const callPct = totalOI > 0 ? Math.round((totalCallOI / totalOI) * 100) : 50;
        const pcRatio = totalPutOI > 0 ? (totalCallOI / totalPutOI) : 1;
        const sentiment = callPct > 55 ? 'CALL' : callPct < 45 ? 'PUT' : 'NEUTRAL';
        const sentimentAr = sentiment === 'CALL' ? 'صعودي' : sentiment === 'PUT' ? 'هبوطي' : 'محايد';

        const topCalls = calls
            .sort((a, b) => (b.open_interest || 0) - (a.open_interest || 0))
            .slice(0, 3)
            .map(c => ({ strike: c.strike, exp: c.expiration_date || '—', oi: c.open_interest || 0 }));

        const topPuts = puts
            .sort((a, b) => (b.open_interest || 0) - (a.open_interest || 0))
            .slice(0, 3)
            .map(p => ({ strike: p.strike, exp: p.expiration_date || '—', oi: p.open_interest || 0 }));

        res.json({
            ok: true,
            data: {
                symbol,
                sentimentSignal: sentiment,
                sentimentAr,
                pcRatio: pcRatio.toFixed(2),
                callCount: totalCallOI,
                putCount: totalPutOI,
                callPct,
                topCalls,
                topPuts,
                source: 'Tradier'
            }
        });

    } catch (error) {
        res.json({ ok: false, error: error.message });
    }
};
