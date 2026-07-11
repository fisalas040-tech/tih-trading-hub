// api/tradier.js
const fetch = require('node-fetch');

// 🔑 استخدم التوكن الخاص بك
const TRADIER_TOKEN = process.env.TRADIER_TOKEN || 'ZN2Xpz1OArR0dSkPMmuyL2nDp2gk';
const TRADIER_ACCOUNT_ID = process.env.TRADIER_ACCOUNT_ID || 'VA28182918';

module.exports = async (req, res) => {
    const action = req.query.action || 'chain';
    const symbol = req.query.symbol || 'SPY';

    try {
        // ✅ جلب Options Chain
        if (action === 'chain') {
            const response = await fetch(`https://api.tradier.com/v1/markets/options/chains?symbol=${symbol}`, {
                headers: {
                    'Authorization': `Bearer ${TRADIER_TOKEN}`,
                    'Accept': 'application/json'
                }
            });
            
            const data = await response.json();
            
            if (data && data.options) {
                res.json({ ok: true, data: data.options });
            } else {
                res.json({ ok: false, message: 'لا توجد بيانات' });
            }
            return;
        }

        // ✅ جلب تدفق الخيارات (إذا كان متاحاً)
        if (action === 'flow') {
            const response = await fetch(`https://api.tradier.com/v1/markets/options/flow?symbol=${symbol}`, {
                headers: {
                    'Authorization': `Bearer ${TRADIER_TOKEN}`,
                    'Accept': 'application/json'
                }
            });
            
            const data = await response.json();
            res.json({ ok: true, data: data.flow || [] });
            return;
        }

        // ✅ جلب معلومات الحساب
        if (action === 'account') {
            const response = await fetch(`https://api.tradier.com/v1/accounts/${TRADIER_ACCOUNT_ID}`, {
                headers: {
                    'Authorization': `Bearer ${TRADIER_TOKEN}`,
                    'Accept': 'application/json'
                }
            });
            
            const data = await response.json();
            res.json({ ok: true, data: data.account || {} });
            return;
        }

        res.json({ ok: false, message: 'إجراء غير معروف' });

    } catch (error) {
        console.error('Tradier API error:', error.message);
        res.json({ ok: false, message: error.message });
    }
};
