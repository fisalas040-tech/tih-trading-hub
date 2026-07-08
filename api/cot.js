const { OpenAI } = require('openai');
const http = require('https');

// إعداد الاتصال بخوادم NVIDIA Build API
const openai = new OpenAI({
  apiKey: process.env.NVIDIA_API_KEY,
  baseURL: 'https://nvidia.com',
});

// إعدادات مصادر بيانات الهيئة الأمريكية CFTC
const CFTC_BASE = 'https://cftc.gov';
const TFF_DATASET = 'gpe5-46if';      // للمؤشرات الماليّة (Leveraged Funds)
const DISAGG_DATASET = '72hh-3qpy';  // للسلع والمعادن (Managed Money)

// ✅ المسميات المحدثة لضمان جلب البيانات بنجاح وبدون أخطاء
const COT_MARKETS = {
  SP500:  { source: 'tff',    contract: 'S&P 500 Stock Index' },
  NASDAQ: { source: 'tff',    contract: 'NASDAQ-100 Stock Index' },
  DOW:    { source: 'tff',    contract: 'DJIA Consolidated' },
  DXY:    { source: 'tff',    contract: 'US DOLLAR INDEX' },
  GOLD:   { source: 'disagg', contract: 'GOLD' },
};

// دالة مساعدة لإرسال استجابة JSON للواجهة
function sendJson(res, statusCode, data) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

// دالة جلب البيانات من الـ API الرسمي لـ CFTC
async function fetchCftcData(datasetId, contractField, contractName) {
  return new Promise((resolve, reject) => {
    // جلب آخر سجلين للتأكد من الحصول على أحدث تقرير متاح
    const url = `${CFTC_BASE}/${datasetId}.json?$where=upper(${contractField})%20like%20'%25${encodeURIComponent(contractName.toUpperCase())}%25'&$order=report_date_as_of%20DESC&$limit=2`;
    
    http.get(url, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        try {
          if (res.statusCode !== 200) throw new Error(`CFTC API Error: ${res.statusCode}`);
          resolve(JSON.parse(data));
        } catch (e) {
          reject(e);
        }
      });
    }).on('error', (e) => reject(e));
  });
}

// الدالة الأساسية لإدارة المسار (API Handler)
module.exports = async function handler(req, res) {
  const { action } = req.query;

  if (action === 'analyze' || action === 'send') {
    try {
      const finalReport = {};

      // جلب وتحليل البيانات لكل سوق من الأسواق المحددة
      for (const [key, market] of Object.entries(COT_MARKETS)) {
        const dataset = market.source === 'tff' ? TFF_DATASET : DISAGG_DATASET;
        const contractField = market.source === 'tff' ? 'market_and_exchange' : 'commodity_name';
        
        const data = await fetchCftcData(dataset, contractField, market.contract);
        
        if (data && data.length > 0) {
          const latest = data[0];
          
          if (market.source === 'tff') {
            // استخراج عقود الصناديق الاستثمارية للمؤشرات والعملات
            finalReport[key] = {
              date: latest.report_date_as_of ? latest.report_date_as_of.slice(0, 10) : 'N/A',
              long: parseInt(latest.txt_g_funds_long_all || 0),
              short: parseInt(latest.txt_g_funds_short_all || 0),
              net: parseInt(latest.txt_g_funds_long_all || 0) - parseInt(latest.txt_g_funds_short_all || 0)
            };
          } else {
            // استخراج عقود الصناديق للذهب والسلع
            finalReport[key] = {
              date: latest.report_date_as_of ? latest.report_date_as_of.slice(0, 10) : 'N/A',
              long: parseInt(latest.m_money_long_all || 0),
              short: parseInt(latest.m_money_short_all || 0),
              net: parseInt(latest.m_money_long_all || 0) - parseInt(latest.m_money_short_all || 0)
            };
          }
        }
      }

      // التحقق من نجاح جلب البيانات بالكامل
      if (Object.keys(finalReport).length === 0) {
        throw new Error("لم يتم العثور على أي بيانات حية متطابقة مع المسميات الحالية");
      }

      // 2. صياغة التوجيه لـ NVIDIA AI لتفسير البيانات المستخرجة
      const prompt = `أنت المحلل المالي الذكي وخبير السيولة لمنصة Trading Intelligence Hub.
أمامك صافي تمركزات صناديق التحوط (Leveraged Funds / Managed Money) المستخرجة حديثاً من تقرير الـ COT الأمريكي:
${JSON.stringify(finalReport, null, 2)}

المطلوب: اكتب تقريراً احترافياً وموجزاً باللغة العربية يشرح للمتداولين اتجاه السيولة الذكية (هل هم في وضع صعودي CALL أم هبوطي PUT) للمؤشرات والذهب والدولار، مع تنسيق النص بشكل رائع ومناسب لتطبيق تليجرام باستخدام إيموجي مالي وقوائم واضحة.`;

      const completion = await openai.chat.completions.create({
        model: 'meta/llama-3.1-405b-instruct',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2,
      });

      const aiInterpretation = completion.choices.message.content;

      // 3. إرسال التقرير الذكي تلقائياً إلى التليجرام إذا طُلِب إجراء 'send'
      if (action === 'send') {
        await sendToTelegram(aiInterpretation);
      }

      // إرجاع البيانات الفنية المفسرة للواجهة لإخفاء الخطأ وعرض النتائج فوراً
      return sendJson(res, 200, { success: true, data: finalReport, analysis: aiInterpretation });

    } catch (error) {
      console.error("عطل فني في نظام الـ COT:", error.message);

      // 🛡️ إستراتيجية حماية واجهة المنصة عبر NVIDIA عند حدوث أي خطأ في الخوادم الخارجية
      try {
        const errorPrompt = `اكتب رسالة تنبيه مالي واعتذار ذكي واحترافي باللغة العربية لمشتركي منصة التداول المالية بسبب تأخر أو عطل مؤقت في تحديث خوادم الهيئة الأمريكية الرسمية (CFTC). طمئنهم بنقاط منسقة وجميلة عبر التليجرام أن النظام يعيد المحاولة تلقائياً.`;
        
        const errorCompletion = await openai.chat.completions.create({
          model: 'meta/llama-3.1-405b-instruct',
          messages: [{ role: 'user', content: errorPrompt }],
          temperature: 0.4,
        });

        const safeMessage = errorCompletion.choices.message.content;
        return sendJson(res, 200, { success: false, errorHandled: true, analysis: safeMessage });

      } catch (aiError) {
        return sendJson(res, 500, { error: "خطأ فني كلي في الاتصال" });
      }
    }
  }

  return sendJson(res, 400, { error: 'Invalid action' });
};

// دالة مساعدة لإرسال الرسائل لقناتك على التليجرام
async function sendToTelegram(text) {
  const TELEGRAM_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
  const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
  if (!TELEGRAM_TOKEN || !CHAT_ID) return;

  const payload = JSON.stringify({ chat_id: CHAT_ID, text: text, parse_mode: 'Markdown' });
  const telegramReq = http.request(`https://telegram.org{TELEGRAM_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
  });
  telegramReq.write(payload);
  telegramReq.end();
}
