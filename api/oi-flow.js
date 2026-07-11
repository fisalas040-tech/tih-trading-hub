// api/oi-flow.js
const fetch = require('node-fetch');

const TRADIER_TOKEN = process.env.TRADIER_TOKEN || 'ZN2Xpz1OArR0dSkPMmuyL2nDp2gk';

module.exports = async (req, res) => {
    const symbol = (req.query.symbol || 'SPY').toUpperCase();

    try {
        console.log(`📊 OI Flow: ${symbol}`);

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

        const strikes = [...calls, ...puts].map(c => ({
            strike: c.strike,
            type: (c.type === 'call' || c.option_type === 'call') ? 'call' : 'put',
            oi: c.open_interest || 0
        }));

        strikes.sort((a, b) => b.oi - a.oi);
        const topStrikes = strikes.slice(0, 30).sort((a, b) => b.strike - a.strike);

        res.json({
            ok: true,
            data: { symbol, spot, strikes: topStrikes, source: 'Tradier' }
        });

    } catch (error) {
        res.json({ ok: false, error: error.message });
    }
};
