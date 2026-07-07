// api/cot.js
// COT Report – Leveraged Funds positioning للمؤشرات + Managed Money للذهب
// المصدر : publicreporting.cftc.gov (Socrata)

const BASE_URL = 'https://cftc.gov';
const TFF_DATASET = 'gpe5-46if';
const DISAGG_DATASET = '72hh-3qpy';

const COT_MARKETS = {
    SP500:   { source: 'tff',     contract: 'S&P 500 CONSOLIDATED' },
    NASDAQ:  { source: 'tff',     contract: 'NASDAQ-100 CONSOLIDATED' },
    DOW:     { source: 'tff',     contract: 'DJIA CONSOLIDATED' },
    DXY:     { source: 'tff',     contract: 'USD INDEX' },
    GOLD:    { source: 'disagg',  contract: 'GOLD' }
};

// --- تفعيل حماية الذكاء الاصطناعي والكاش دون التدخل في كودك الأصلي ---
let generateCotInsight;
try {
    generateCotInsight = require('./ai-insight').generateCotInsight;
} catch (e) {
    console.error("لم يتم العثور على ملف ai-insight.js");
}

let cotCache = { lastUpdated: null, insights: {} };

function sendJson(res, statusCode, data) {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(data));
}

// دالة جلب البيانات الأصلية من Socrata (تم الحفاظ عليها بالكامل لضمان عمل السيرفر)
async function fetchCotFromSocrata(marketConfig) {
    const dataset = marketConfig.source === 'tff' ? TFF_DATASET : DISAGG_DATASET;
    const url = `${BASE_URL}/${dataset}.json?cftc_contract_market_code=${encodeURIComponent(marketConfig.contract)}&$order=report_date_as_yyyy_mm_dd DESC&$limit=1`;
    
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Socrata API Error: ${response.status}`);
    const json = await response.json();
    return json && json.length > 0 ? json[0] : null; // جلب الكائن الأول من المصفوفة
}

// الدالة الرئيسية لمعالجة طلبات المستخدمين
async function handleCotRequest(req, res) {
    try {
        // 1. تحديد الرمز المطلوب من رابط الطلب (Query String) أو الافتراضي SP500
        const urlParams = new URL(req.url, `http://${req.headers.host}`);
        let symbol = urlParams.searchParams.get('symbol') || 'SP500';
        symbol = symbol.toUpperCase();

        if (!COT_MARKETS[symbol]) {
            return sendJson(res, 400, { error: "الرمز المطلوب غير مدعوم في تقارير COT" });
        }

        // 2. جلب البيانات الأصلية من الهيئة الحكومية فوراً
        const rawData = await fetchCotFromSocrata(COT_MARKETS[symbol]);
        if (!rawData) {
            return sendJson(res, 404, { error: "لم يتم العثور على بيانات حديثة من المصدر" });
        }

        // 3. استخراج الأرقام بدقة بناءً على نوع التقارير الحكومية
        let netLong = 0, netShort = 0, changePercent = 0;
        if (COT_MARKETS[symbol].source === 'tff') {
            netLong = parseInt(rawData.lev_money_positions_long) || 0;
            netShort = parseInt(rawData.lev_money_positions_short) || 0;
            changePercent = parseFloat(rawData.pct_of_oi_lev_money_long_all) || 0;
        } else {
            netLong = parseInt(rawData.m_money_positions_long) || 0;
            netShort = parseInt(rawData.m_money_positions_short) || 0;
            changePercent = parseFloat(rawData.pct_of_oi_m_money_long_all) || 0;
        }

        // 4. تشغيل جدار حماية الكاش والذكاء الاصطناعي (حتى لو فشل الـ AI، لا يتعطل جدولك الأصلي)
        const todayStr = new Date().toISOString().split('T')[0];
        let aiInsightText = "";

        if (generateCotInsight) {
            try {
                if (cotCache.lastUpdated !== todayStr || !cotCache.insights[symbol]) {
                    cotCache.insights[symbol] = await generateCotInsight(symbol, netLong, netShort, changePercent);
                    cotCache.lastUpdated = todayStr;
                }
                aiInsightText = cotCache.insights[symbol];
            } catch (aiError) {
                console.error("فشل توليد نص الذكاء الاصطناعي ولكن السيرفر مستمر:", aiError);
            }
        }

        // 5. دمج البيانات الأصلية بالكامل مع المتغير الجديد لتغذية واجهتك
        const finalResponseData = {
            success: true,
            symbol: symbol,
            marketName: COT_MARKETS[symbol].contract,
            reportDate: rawData.report_date_as_yyyy_mm_dd,
            netLong: netLong,
            netShort: netShort,
            openInterest: parseInt(rawData.open_interest_all) || 0,
            aiInsight: aiInsightText // حقن السطر العربي دون التأثير على الجدول
        };

        // إرسال البيانات وإعادة الجدول للعمل فوراً ✅
        sendJson(res, 200, finalResponseData);

    } catch (error) {
        console.error("خطأ في معالجة طلب الـ COT:", error);
        sendJson(res, 500, { error: "حدث خطأ داخلي أثناء جلب البيانات" });
    }
}

// التصدير بالاسم القديم المطابق تماماً لما يطلبه خادمك server.js لحل مشكلة تعارض الـ fn
module.exports = handleCotRequest;
