// api/gex.js - باستخدام Tradier API مباشرة
const fetch = require('node-fetch');

const TOKEN = 'ZN2Xpz1OArR0dSkPMmuyL2nDp2gk';

// ✅ دالة حساب Gamma
function calcGamma(S, K, T, iv) {
    try {
        if (T <= 0 || iv <= 0) return 0;
        const d1 = (Math.log(S / K) + (0.05 + 0.5 * iv * iv) * T) / (iv * Math.sqrt(T));
        const nd1 = Math.exp(-0.5 * d1 * d1) / Math.sqrt(2 * Math.PI);
        return nd1 / (S * iv * Math.sqrt(T)) || 0;
    } catch {
        return 0;
    }
}

module.exports = async (req, res) => {
    const symbol = req.query.symbol || 'SPY';
    
    try {
        console.log(`📊 GEX: جلب ${symbol} من Tradier...`);
        
        // ✅ جلب البيانات مباشرة من Tradier (بدون Proxy)
        const url = `https://api.tradier.com/v1/markets/options/chains?symbol=${symbol}`;
        const response = await fetch(url, {
            headers: {
                'Authorization': `Bearer ${TOKEN}`,
                'Accept': 'application/json'
            }
        });
        
        if (!response.ok) {
            const text = await response.text();
            console.error(`❌ Tradier GEX فشل: ${response.status}`);
            return res.json({
                ok: false,
                error: `HTTP ${response.status}`,
                details: text.substring(0, 200)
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
            spot = calls.sort((a, b) => Math.abs(a.strike))[0]?.strike || 0;
        }
        if (spot === 0 && puts.length > 0) {
            spot = puts.sort((a, b) => Math.abs(a.strike))[0]?.strike || 0;
        }
        if (spot === 0) {
            return res.json({ ok: false, error: 'لا يوجد سعر' });
        }
        
        // ✅ حساب GEX لكل Strike
        const gexMap = {};
        const T = 0.05; // ~18 يوم
        
        [...calls, ...puts].forEach(c => {
            const key = c.strike;
            if (!gexMap[key]) {
                gexMap[key] = { strike: c.strike, callGEX: 0, putGEX: 0, callOI: 0, putOI: 0 };
            }
            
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
        
        const strikes = Object.values(gexMap).map(s => ({
            ...s,
            netGEX: s.callGEX - s.putGEX
        }));
        
        // ✅ الإحصائيات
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
        const sorted = [...strikes].sort((a, b) => a.strike - b.strike);
        for (let j = 1; j < sorted.length; j++) {
            if (sorted[j - 1].netGEX < 0 && sorted[j].netGEX >= 0) {
                hvl = sorted[j].strike;
                break;
            }
        }
        if (!hvl) {
            hvl = sorted.reduce((p, c) => 
                Math.abs(c.netGEX) < Math.abs(p.netGEX) ? c : p
            ).strike;
        }
        
        // ✅ أعلى 20 Strike
        const topStrikes = [...strikes]
            .sort((a, b) => Math.abs(b.netGEX) - Math.abs(a.netGEX))
            .slice(0, 20)
            .sort((a, b) => b.strike - a.strike);
        
        const isLongGamma = totalNetGEX > 0;
        const gexRatio = totalPutGEX > 0 ? (totalCallGEX / totalPutGEX).toFixed(2) : '—';
        
        console.log(`✅ GEX نجح لـ ${symbol}: ${topStrikes.length} Strikes`);
        
        res.json({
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
                aboveHVL: spot > hvl,
                strikes: topStrikes,
                source: 'Tradier'
            }
        });
        
    } catch (error) {
        console.error('❌ GEX Error:', error.message);
        res.json({
            ok: false,
            error: error.message
        });
    }
};
