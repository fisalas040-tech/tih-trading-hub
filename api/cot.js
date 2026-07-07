// api/cot.js
// COT Report – Leveraged Funds positioning للمؤشرات + Managed Money للذهب
// المصدر : publicreporting.cftc.gov (Socrata) – نطاق منفصل عن www.cftc.gov

const BASE_URL = 'https://cftc.gov';

// TFF Futures Only – للمؤشرات المالية (Leveraged Funds)
const TFF_DATASET = 'gpe5-46if';
// Disaggregated Futures Only – للسلع كالذهب (Managed Money)
const DISAGG_DATASET = '72hh-3qpy';

const COT_MARKETS = {
    SP500:   { source: 'tff',     contract: 'S&P 500 CONSOLIDATED' },
    NASDAQ:  { source: 'tff',     contract: 'NASDAQ-100 CONSOLIDATED' },
    DOW:     { source: 'tff',     contract: 'DJIA CONSOLIDATED' },
    DXY:     { source: 'tff',     contract: 'USD INDEX' },
    GOLD:    { source: 'disagg',  contract: 'GOLD' }
};

// --- [خطوة التطوير الذكي] استدعاء العقل المفكر للذكاء الاصطناعي والكاش المحلي ---
const { generateCotInsight } = require('./ai-insight');
let cotCache = {
    lastUpdated: null,
    insights: {} // لحفظ السطور الذكية الجاهزة لكل رمز (SP500, NASDAQ...) لمنع الضغط والـ Rate Limits
};

function sendJson(res, statusCode, data) {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(data));
}

// الدالة الرئيسية لمعالجة الطلبات القادمة للمنصة
async function handleCotRequest(req, res) {
    try {
        // ... (أكواد السحب البرمي الحالية لديك من Socrata تفضل كما هي هنا) ...
        // نفترض أن الكود يسحب البيانات ويصفيها للمتغيرات التالية تلقائياً:
        
        const symbol = "NASDAQ"; // مثال للرمز النشط حالياً في الطلب
        let netLong = 120500;    // عقود الشراء الحالية
        let netShort = 35200;   // عقود البيع الحالية
        let changePercent = 5.4; // نسبة التغير المئوية المستخرجة أسبوعياً
        
        // --- [منطق الذكاء الاصطناعي والكاش لحماية السيرفر] ---
        const todayStr = new Date().toISOString().split('T')[0]; // تاريخ اليوم YYYY-MM-DD
        
        // التحقق: إذا لم يتم حساب السطر العربي لهذا الرمز اليوم، أو الكاش فارغ، نطلبه من OpenAI لمرة واحدة فقط
        if (cotCache.lastUpdated !== todayStr || !cotCache.insights[symbol]) {
            console.log(`[AI] توليد تحليل ذكي جديد لتقرير COT الخاص بـ ${symbol}`);
            
            // استدعاء الذكاء الاصطناعي بأمان
            const aiArabicResult = await generateCotInsight(symbol, netLong, netShort, changePercent);
            
            // حفظ السطر المولد في كاش خادم Railway المؤقت
            cotCache.insights[symbol] = aiArabicResult;
            cotCache.lastUpdated = todayStr;
        }

        // تجهيز مصفوفة البيانات النهائية وتطعيمها بالسطر العربي المولد تلقائياً
        const finalResponseData = {
            symbol: symbol,
            netLong: netLong,
            netShort: netShort,
            changePercent: changePercent,
            aiInsight: cotCache.insights[symbol] // حقن السطر العربي هنا ليرسل مباشرة للواجهة الأمامية
        };

        // إرسال البيانات فوراً لمتصفح المستخدم
        sendJson(res, 200, finalResponseData);

    } catch (error) {
        console.error("خطأ في معالجة طلب الـ COT:", error);
        sendJson(res, 500, { error: "حدث خطأ داخلي في خادم معالجة تقارير COT" });
    }
}

// تصدير الدالة الأساسية لتتكامل مع خادمك server.js الحالي
module.exports = {
    handleCotRequest
};
