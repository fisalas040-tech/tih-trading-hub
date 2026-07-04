// ==============================================================================
// || TIH cot.js v3.0 - نظام تقرير COT المطور للأسهم القيادية والأوبشن الشهري
// ==============================================================================

// جلب متغيرات البيئة السحابية المخزنة للسيرفر والتلجرام
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHAT_ID   = process.env.TELEGRAM_CHAT_ID;
const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

// --- 1. تحديث قائمة الأسواق لتشمل الأسهم القيادية المطلوبة بدقة لسيولة الكبار ---
const MARKET_NAMES = {
    'SP500': { search: 'S&P 500', emoji: '📊' },
    'NASDAQ': { search: 'NASDAQ', emoji: '💻' },
    'AAPL': { search: 'APPLE INC.', emoji: '🍏' },
    'NVDA': { search: 'NVIDIA CORP.', emoji: '🧠' },
    'MSFT': { search: 'MICROSOFT CORP.', emoji: '🖥️' },
    'AMZN': { search: 'AMAZON.COM INC.', emoji: '📦' }
};

// دالة جلب البيانات والتحقق من قاعدة بيانات Upstash Redis
async function kvGet(key) {
    try {
        const r = await fetch(`${UPSTASH_URL}/get/${key}`, {
            headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` }
        });
        const d = await r.json();
        return d.result ? JSON.parse(d.result) : null;
    } catch(e) { return null; }
}

async function kvSet(key, value, ex=21600) {
    try {
        await fetch(`${UPSTASH_URL}/set/${key}/?EX=${ex}`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
            body: JSON.stringify(value)
        });
    } catch(e) { return false; }
}

// --- 2. دالة إرسال التنبيهات الفورية إلى بوت وقناة التلجرام تلقائياً ---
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
    } catch (e) { console.error("خطأ في إرسال التلجرام:", e); }
}

// --- 3. الدالة الرئيسية لمعالجة بيانات الـ COT وإطلاق الإشارات الحية ---
async function processCOTData(marketKey, leveragedLong, leveragedShort) {
    // حساب صافي مراكز صناديق التحوط (Net Position)
    let netPosition = leveragedLong - leveragedShort;
    let oldData = await kvGet(`cot_last_${marketKey}`);
    
    // التحقق من حدوث تغيير حاد في سيولة الكبار لفتح صفقة أوبشن شهرية
    let signal = "محايد ⚪";
    let message = "";
    let market = MARKET_NAMES[marketKey];

    // إذا تخطى صافي الشراء 15 ألف عقد تفوق للمشترين (الكول الشهري)
    if (netPosition > 15000) {
        signal = "🟢 شراء قوي (CALL شهري)";
        message = `🚨 *إشارة COT حية - منصة TIH* 🚨\n\n` +
                  `${market.emoji} السهم: *${market.search} (${marketKey})*\n` +
                  `📊 حالة السيولة: *${signal}*\n` +
                  `🐋 عقود صناديق التحوط: *+${netPosition.toLocaleString()}* عقد شراء صافي.\n` +
                  `💡 *التوصية*: سيولة الكبار صاعدة، ابحث عن مناطق دعم لدخول عقد كول شهري (صلاحية 30-45 يوماً).`;
    } 
    // إذا تخطى صافي البيع 15 ألف عقد تفوق للبائعين (البوت الشهري)
    else if (netPosition < -15000) {
        signal = "🔴 بيع قوي (PUT شهري)";
        message = `🚨 *إشارة COT حية - منصة TIH* 🚨\n\n` +
                  `${market.emoji} السهم: *${market.search} (${marketKey})*\n` +
                  `📊 حالة السيولة: *${signal}*\n` +
                  `🐋 عقود صناديق التحوط: *${netPosition.toLocaleString()}* عقد بيع صافي.\n` +
                  `💡 *التوصية*: سيولة صناع السوق تحوطية هابطة، ابحث عن كسر دعوم لدخول عقد بوت شهري.`;
    }

    // إرسال الرسالة إلى تلجرام فوراً إذا كانت الإشارة جديدة ولم تتكرر لمنع الإزعاج
    if ((signal !== "محايد ⚪") && (!oldData || oldData.signal !== signal)) {
        await sendTelegramAlert(message);
        // حفظ الإشارة الحالية في قاعدة البيانات لمنع التكرار
        await kvSet(`cot_last_${marketKey}`, { signal: signal, net: netPosition });
    }

    return { signal: signal, net: netPosition };
}
// --- أضف هذا السطر في نهاية ملف cot.js تماماً لإصلاح خطأ السيرفر ---
module.exports = { processCOTData, kvGet, kvSet, sendTelegramAlert };
