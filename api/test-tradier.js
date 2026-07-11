const fetch = require('node-fetch');
const TOKEN = 'ZN2Xpz1OArR0dSkPMmuyL2nDp2gk';

module.exports = async (req, res) => {
    const action = req.query.action || 'ping';
    const symbol = req.query.symbol || 'SPY';
    
    try {
        if (action === 'ping') {
            return res.json({ ok: true, message: '✅ Test API is working!' });
        }
        
        if (action === 'expirations') {
            const r = await fetch(`https://api.tradier.com/v1/markets/options/expirations?symbol=${symbol}`, {
                headers: { 'Authorization': `Bearer ${TOKEN}`, 'Accept': 'application/json' }
            });
            const d = await r.json();
            return res.json({ ok: true, data: d });
        }
        
        if (action === 'chain') {
            const exp = req.query.exp || '2026-07-17';
            const r = await fetch(`https://api.tradier.com/v1/markets/options/chains?symbol=${symbol}&expiration=${exp}`, {
                headers: { 'Authorization': `Bearer ${TOKEN}`, 'Accept': 'application/json' }
            });
            const d = await r.json();
            return res.json({ ok: true, data: d });
        }
        
        res.json({ ok: false, error: 'إجراء غير معروف' });
    } catch (e) {
        res.json({ ok: false, error: e.message });
    }
};
