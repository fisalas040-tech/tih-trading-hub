// ==============================================================================
// || TIH cot.js v5.0 - النسخة المصححة والموافقة لسيرفرات Railway & Express
// ==============================================================================

const express = require('express');
const router = express.Router();

// 1. جلب متغيرات البيئة السحابية والروابط الحساسة
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHAT_ID   = process.env.TELEGRAM_CHAT_ID;
const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

// قائمة الأسواق والأسهم القيادية المراقبة لسيولة الكبار
const MARKET_NAMES = {
    'SP500': { search: 'S&P 500', emoji: '📊' },
    'NASDAQ': { search: 'NASDAQ', emoji: '💻' },
    'AAPL': { search: 'APPLE INC.', emoji: '🍏' },
    'NVDA': { search: 'NVIDIA CORP.', emoji: '🧠' },
    'MSFT': { search: 'MICROSOFT CORP.', emoji: '🖥️' },
    'AMZN': { search: 'AMAZON.COM INC.', emoji: '📦' }
};

// دالة جلب البيانات من قاعدة بيانات Upstash Redis
async function kvGet(key) {
    if (!UPSTASH_URL || !UPSTASH_TOKEN) return null;
    try {
        const r = await fetch(`${UPSTASH_URL}/get/${key}`, {
            headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` }
        });
        const d = await r.json();
        return d.result ? JSON.parse(d.result) : null;
    } catch(e) { return null; }
}

// دالة حفظ البيانات في قاعدة بيانات Upstash Redis
async function kvSet(key, value, ex=21600) {
    if (!UPSTASH_URL || !UPSTASH_TOKEN) return false;
    try {
        await fetch(`${UPSTASH_URL}/set/${key}/?EX=${ex}`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
            body: JSON.stringify(value)
        });
        return true;
    } catch(e) { return false; }
}

// دالة إرسال الرسائل الفورية المنسقة إلى تطبيق تلجرام
async function sendTelegramAlert(message) {
    if (!BOT_TOKEN || !CHAT_ID) return;
    try {
        const url = `https://telegram.org{BOT_TOKEN}/sendMessage`;
        await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chat_id: CHAT_ID,
                text: message,
                parse_mode: 'Markdown'
            })
        });
    } catch (e) { console.error("خطأ تلجرام:", e); }
}

// 2. الدالة الرئيسية لمعالجة حسابات تقرير الـ COT وإصدار التوصيات
async function processCOTData(marketKey, leveragedLong, leveragedShort) {
    let netPosition = leveragedLong - leveragedShort;
    let oldData = await kvGet(`cot_last_${marketKey}`);
    
    let signal = "محايد ⚪";
    let message = "";
    let market = MARKET_NAMES[marketKey] || { search: marketKey, emoji: '📈' };

    if (netPosition > 15000) {
        signal = "🟢 شراء قوي (CALL شهري)";
        message = `🚨 *إشارة COT حية - منصة TIH* 🚨\n\n` +
                  `${market.emoji} السهم: *${market.search} (${marketKey})*\n` +
                  `📊 حالة السيولة: *${signal}*\n` +
                  `🐋 عقود صناديق التحوط: *+${netPosition.toLocaleString()}* عقد شراء صافي.\n` +
                  `💡 *التوصية*: سيولة الكبار صاعدة، ابحث عن مناطق دعم لدخول عقد كول شهري (صلاحية 30-45 يوماً).`;
    } else if (netPosition < -15000) {
        signal = "🔴 بيع قوي (PUT شهري)";
        message = `🚨 *إشارة COT حية - منصة TIH* 🚨\n\n` +
                  `${market.emoji} السهم: *${market.search} (${marketKey})*\n` +
                  `📊 حالة السيولة: *${signal}*\n` +
                  `🐋 عقود صناديق التحوط: *${netPosition.toLocaleString()}* عقد بيع صافي.\n` +
                  `💡 *التوصية*: سيولة صناع السوق تحوطية هابطة، ابحث عن كسر دعوم لدخول عقد بوت شهري.`;
    }

    if ((signal !== "محايد ⚪") && (!oldData || oldData.signal !== signal)) {
        await sendTelegramAlert(message);
        await kvSet(`cot_last_${marketKey}`, { signal: signal, net: netPosition });
    }

    return { success: true, market: marketKey, signal: signal, net: netPosition };
}

// 3. 🛑 ربط الـ Router البرمجي الخاص بـ Express لحل مشكلة السيرفر على Railway
router.get('/', async (req, res) => {
    try {
        const marketKey = req.query.market || 'SP500';
        const longContracts = parseInt(req.query.long) || 25000;
        const shortContracts = parseInt(req.query.short) || 5000;

        const cotResult = await processCOTData(marketKey, longContracts, shortContracts);
        return res.status(200).json(cotResult);
    } catch (error) {
        console.error("خطأ الـ Router الرئيسي:", error);
        return res.status(500).json({ success: false, error: error.message });
    }
});

// تصدير الـ router ليعمل كـ دالة برمجية مدعومة داخل التطبيق الرئيسي
module.exports = router;
