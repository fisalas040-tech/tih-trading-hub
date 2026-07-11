// api/tradier.js
const fetch = require('node-fetch');

const TRADIER_TOKEN = process.env.TRADIER_TOKEN || 'ZN2Xpz1OArR0dSkPMmuyL2nDp2gk';

module.exports = async (req, res) => {
    const symbol = (req.query.symbol || 'SPY').toUpperCase();
    const action = req.query.action || 'chain';

    try {
        console.log(`📊 Tradier API: ${action} لـ ${symbol}`);

        const url = `https://api.tradier.com/v1/markets/options/chains?symbol=${symbol}`;
        const response = await fetch(url, {
            headers: {
                'Authorization': `Bearer ${TRADIER_TOKEN}`,
                'Accept': 'application/json',
                'User-Agent': 'TIH-Trading-Hub/2.0'
            }
        });

        if (!response.ok) {
            const text = await response.text();
            console.error(`❌ Tradier فشل: ${response.status}`);
            return res.json({
                ok: false,
                error: `HTTP ${response.status}`,
                message: text.substring(0, 200)
            });
        }

        const data = await response.json();
        res.json({ ok: true, data: data.options || {} });

    } catch (error) {
        console.error(`❌ Tradier خطأ:`, error.message);
        res.json({ ok: false, error: error.message });
    }
};
