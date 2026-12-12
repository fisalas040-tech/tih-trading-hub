// api/gex.js — مُصلّح
// التصليحات:
// 1) إزالة التوكن المكشوف بالكود — env فقط
// 2) spot صحيح من quote حقيقي لنفس الرمز (بدون SYMBOL_MAP كي لا يختلط SPX بـ SPY)
// 3) استخدام greeks.gamma الحقيقية من Tradier بدل حساب Black-Scholes يدوي بـ T ثابت
// 4) دعم expiration اختياري من query، وإلا أقرب تاريخ

// Uses the built-in fetch available in Node 18+.
const TRADIER_TOKEN = process.env.TRADIER_TOKEN;
const TRADIER_BASE = 'https://api.tradier.com/v1';

async function getSpot(symbol) {
    const r = await fetch(`${TRADIER_BASE}/markets/quotes?symbols=${encodeURIComponent(symbol)}`, {
        headers: { Authorization: `Bearer ${TRADIER_TOKEN}`, Accept: 'application/json' }
    });
    if (!r.ok) throw new Error(`quote HTTP ${r.status}`);
    const data = await r.json();
    const q = data?.quotes?.quote;
    const quote = Array.isArray(q) ? q[0] : q;
    if (!quote || quote.last == null) throw new Error('لا يوجد سعر لهذا الرمز');
    return quote.last;
}

module.exports = async (req, res) => {
    if (!TRADIER_TOKEN) {
        return res.json({ ok: false, error: 'TRADIER_TOKEN غير مضبوط في env' });
    }

    const symbol = (req.query.symbol || 'SPY').toUpperCase();
    const requestedExp = req.query.expiration; // اختياري

    try {
        // 1) السعر الحقيقي لنفس رمز السلسلة
        const spot = await getSpot(symbol);

        // 2) تاريخ الانتهاء
        let expiration = requestedExp;
        if (!expiration) {
            const expUrl = `${TRADIER_BASE}/markets/options/expirations?symbol=${symbol}`;
            const expRes = await fetch(expUrl, {
                headers: { Authorization: `Bearer ${TRADIER_TOKEN}`, Accept: 'application/json' }
            });
            const expData = await expRes.json();
            const expirations = expData?.expirations?.expiration || [];
            if (!expirations.length) return res.json({ ok: false, error: 'لا توجد تواريخ انتهاء' });
            expiration = expirations[0];
        }
        console.log(`📊 GEX: ${symbol} @ ${expiration} — spot=${spot}`);

        // 3) Options Chain مع greeks حقيقية
        const chainUrl = `${TRADIER_BASE}/markets/options/chains?symbol=${symbol}&expiration=${expiration}&greeks=true`;
        const r = await fetch(chainUrl, {
            headers: { Authorization: `Bearer ${TRADIER_TOKEN}`, Accept: 'application/json' }
        });
        if (!r.ok) {
            const text = await r.text();
            return res.json({ ok: false, error: `Tradier: ${r.status}`, details: text.substring(0, 200) });
        }

        const d = await r.json();
        const allOptions = d?.options?.option || [];
        if (!allOptions.length) return res.json({ ok: false, error: 'لا توجد بيانات خيارات' });

        // 4) تجميع GEX الحقيقي لكل strike باستخدام gamma من Tradier
        const map = {};
        for (const opt of allOptions) {
            const strike = opt.strike;
            const oi = opt.open_interest || 0;
            const gamma = opt.greeks?.gamma || 0;
            if (!oi || !gamma) continue;

            if (!map[strike]) map[strike] = { strike, callGEX: 0, putGEX: 0 };

            const val = oi * gamma * 100 * spot * spot * 0.01; // $ لكل 1% حركة
            if (opt.option_type === 'call') map[strike].callGEX += val;
            else map[strike].putGEX += val;
        }

        const strikes = Object.values(map).map(s => ({ ...s, netGEX: s.callGEX - s.putGEX }));
        const totalCall = strikes.reduce((s, x) => s + x.callGEX, 0);
        const totalPut = strikes.reduce((s, x) => s + x.putGEX, 0);

        const callWall = strikes.filter(s => s.strike > spot).sort((a, b) => b.callGEX - a.callGEX)[0];
        const putWall = strikes.filter(s => s.strike < spot).sort((a, b) => b.putGEX - a.putGEX)[0];

        // HVL: أول نقطة يتحول عندها صافي GEX من سالب لموجب صعوداً
        let hvl = null;
        const sorted = [...strikes].sort((a, b) => a.strike - b.strike);
        for (let j = 1; j < sorted.length; j++) {
            if (sorted[j - 1].netGEX < 0 && sorted[j].netGEX >= 0) { hvl = sorted[j].strike; break; }
        }
        if (!hvl) hvl = strikes.reduce((p, c) => Math.abs(c.netGEX) < Math.abs(p.netGEX) ? c : p).strike;

        // للجدول/الأعلى أهمية
        const top = [...strikes]
            .sort((a, b) => Math.abs(b.netGEX) - Math.abs(a.netGEX))
            .slice(0, 20)
            .sort((a, b) => b.strike - a.strike);

        // للرسم المنحني (كل الـ strikes بترتيب تصاعدي، بوحدة $bn/1%)
        const curve = sorted.map(s => ({
            strike: s.strike,
            gex_bn: +(s.netGEX / 1e9).toFixed(4)
        }));

        res.json({
            ok: true,
            data: {
                symbol,
                spot,
                expiration,
                totalCallGEX: totalCall,
                totalPutGEX: totalPut,
                totalNetGEX: totalCall - totalPut,
                callWall: callWall?.strike || null,
                putWall: putWall?.strike || null,
                hvl,
                aboveHVL: spot > hvl,
                strikes: top,
                curve,
                source: 'Tradier (real greeks)',
                isLongGamma: totalCall > totalPut
            }
        });
    } catch (e) {
        console.error('❌ GEX خطأ:', e.message);
        res.json({ ok: false, error: e.message });
    }
};
