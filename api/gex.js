// api/gex.js
const fetch = require('node-fetch');

const TRADIER_TOKEN = process.env.TRADIER_TOKEN || 'ZN2Xpz1OArR0dSkPMmuyL2nDp2gk';

// ✅ حساب Gamma من Black-Scholes
function calcGamma(S, K, T, iv) {
    try {
        if (T <= 0 || iv <= 0) return 0;
        const d1 = (Math.log(S / K) + (0.05 + 0.5 * iv * iv) * T) / (iv * Math.sqrt(T));
        const nd1 = Math.exp(-0.5 * d1 * d1) / Math.sqrt(2 * Math.PI);
        const gamma = nd1 / (S * iv * Math.sqrt(T));
        return isNaN(gamma) || !isFinite(gamma) ? 0 : gamma;
    } catch (e) {
        return 0;
    }
}

module.exports = async (req, res) => {
    const symbol = (req.query.symbol || 'SPY').toUpperCase();

    try {
        console.log(`📊 GEX: جلب بيانات ${symbol} من Tradier...`);

        // ✅ جلب Options Chain من Tradier
        const response = await fetch(`https://api.tradier.com/v1/markets/options/chains?symbol=${symbol}`, {
            headers: {
                'Authorization': `Bearer ${TRADIER_TOKEN}`,
                'Accept': 'application/json',
                'User-Agent': 'TIH-Trading-Hub/2.0'
            }
        });

        if (!response.ok) {
            const text = await response.text();
            console.error(`❌ Tradier GEX فشل: ${response.status} - ${text}`);
            return res.json({
                ok: false,
                error: `HTTP ${response.status}`,
                message: text.substring(0, 200)
            });
        }

        const data = await response.json();

        if (!data || !data.options) {
            return res.json({ ok: false, error: 'لا توجد بيانات' });
        }

        const calls = data.options.calls || [];
        const puts = data.options.puts || [];

        // ✅ الحصول على السعر الحالي
        let spot = 0;
        if (calls.length > 0) {
            const sorted = calls.sort((a, b) => Math.abs(a.strike - 0));
            spot = sorted.length > 0 ? sorted[0].strike : 0;
        }
        if (spot === 0 && puts.length > 0) {
            const sorted = puts.sort((a, b) => Math.abs(a.strike - 0));
            spot = sorted.length > 0 ? sorted[0].strike : 0;
        }
        if (spot === 0) {
            return res.json({ ok: false, error: 'لا يوجد سعر' });
        }

        // ✅ حساب GEX لكل Strike
        const gexMap = {};
        const allContracts = [...calls, ...puts];

        allContracts.forEach((c) => {
            const key = c.strike.toString();
            if (!gexMap[key]) {
                gexMap[key] = {
                    strike: c.strike,
                    callGEX: 0,
                    putGEX: 0,
                    callOI: 0,
                    putOI: 0
                };
            }

            const T = 0.05; // ~18 يوم
            const iv = c.iv || 0.3;
            const gamma = calcGamma(spot, c.strike, T, iv);
            const gexValue = (c.open_interest || 0) * gamma * 100 * spot;

            const type = c.type || c.option_type || 'call';
            if (type === 'call' || type === 'CALL') {
                gexMap[key].callGEX += gexValue;
                gexMap[key].callOI += (c.open_interest || 0);
            } else {
                gexMap[key].putGEX += gexValue;
                gexMap[key].putOI += (c.open_interest || 0);
            }
        });

        const strikes = Object.values(gexMap)
            .map(s => {
                s.netGEX = s.callGEX - s.putGEX;
                return s;
            })
            .sort((a, b) => a.strike - b.strike);

        const totalCallGEX = strikes.reduce((s, x) => s + x.callGEX, 0);
        const totalPutGEX = strikes.reduce((s, x) => s + x.putGEX, 0);
        const totalNetGEX = totalCallGEX - totalPutGEX;

        // ✅ Call Wall و Put Wall
        const callWall = strikes
            .filter(s => s.strike > spot)
            .sort((a, b) => b.callGEX - a.callGEX)[0];

        const putWall = strikes
            .filter(s => s.strike < spot)
            .sort((a, b) => b.putGEX - a.putGEX)[0];

        // ✅ HVL (Gamma Flip)
        let hvl = null;
        for (let j = 1; j < strikes.length; j++) {
            if (strikes[j - 1].netGEX < 0 && strikes[j].netGEX >= 0) {
                hvl = strikes[j].strike;
                break;
            }
        }
        if (!hvl) {
            hvl = strikes.reduce((p, c) =>
                Math.abs(c.netGEX) < Math.abs(p.netGEX) ? c : p
            ).strike;
        }

        const isLongGamma = totalNetGEX > 0;
        const gexRatio = totalPutGEX > 0 ? (totalCallGEX / totalPutGEX).toFixed(2) : '—';

        // ✅ أعلى 20 Strike
        const topStrikes = [...strikes]
            .sort((a, b) => Math.abs(b.netGEX) - Math.abs(a.netGEX))
            .slice(0, 20)
            .sort((a, b) => b.strike - a.strike);

        const result = {
            ok: true,
            data: {
                symbol: symbol,
                spot: spot,
                totalCallGEX: totalCallGEX,
                totalPutGEX: totalPutGEX,
                totalNetGEX: totalNetGEX,
                gexRatio: gexRatio,
                isLongGamma: isLongGamma,
                gammaRegime: isLongGamma ? 'LONG GAMMA' : 'SHORT GAMMA',
                gammaRegimeAr: isLongGamma ?
                    '🟢 Long Gamma — حركة محدودة ومستقرة' :
                    '🔴 Short Gamma — تقلبات عالية',
                callWall: callWall?.strike || null,
                putWall: putWall?.strike || null,
                hvl: hvl,
                aboveHVL: spot > (hvl || 0),
                strikes: topStrikes,
                contractCount: allContracts.length,
                source: 'Tradier'
            }
        };

        console.log(`✅ GEX نجح لـ ${symbol}: ${topStrikes.length} Strikes`);
        res.json(result);

    } catch (error) {
        console.error(`❌ GEX خطأ:`, error.message);
        res.json({
            ok: false,
            error: error.message
        });
    }
};
