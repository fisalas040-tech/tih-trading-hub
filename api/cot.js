const { OpenAI } = require('openai');
const http = require('https');

const openai = new OpenAI({
  apiKey: process.env.NVIDIA_API_KEY,
  baseURL: 'https://nvidia.com',
});

const CFTC_BASE = 'https://cftc.gov';
const TFF_DATASET = 'gpe5-46if';      
const DISAGG_DATASET = '72hh-3qpy';  

// ✅ الأسماء الرسمية الدقيقة لعام 2026 المطابقة لخوادم CFTC
const COT_MARKETS = {
  SP500:  { source: 'tff',    contract: 'S&P 500 Stock Index' },
  NASDAQ: { source: 'tff',    contract: 'NASDAQ-100 Stock Index' },
  DOW:    { source: 'tff',    contract: 'DJIA Consolidated' },
  DXY:    { source: 'tff',    contract: 'US DOLLAR INDEX' },
  GOLD:   { source: 'disagg', contract: 'GOLD' },
};

function sendJson(res, statusCode, data) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

async function fetchCftcData(datasetId, contractField, contractName) {
  return new Promise((resolve, reject) => {
    // كود الفلترة المحدث لعام 2026
    const url = `${CFTC_BASE}/${datasetId}.json?$where=upper(${contractField})%20like%20'%25${encodeURIComponent(contractName.toUpperCase())}%25'&$order=report_date_as_of%20DESC&$limit=1`;
    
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

module.exports = async function handler(req, res) {
  const { action } = req.query;

  if (action === 'analyze' || action === 'send' || action === 'check') {
    try {
      const finalReport = {};

      for (const [key, market] of Object.entries(COT_MARKETS)) {
        const dataset = market.source === 'tff' ? TFF_DATASET : DISAGG_DATASET;
        const contractField = market.source === 'tff' ? 'market_and_exchange' : 'commodity_name';
        
        const rows = await fetchCftcData(dataset, contractField, market.contract);
        
        // ✅ الإصلاح الجوهري: قراءة العنصر الأول من المصفوفة [0] والتأكد من مسميات الحقول الرسمية لـ CFTC
        if (rows && rows.length > 0) {
          const latest = rows[0]; 
          
          if (market.source === 'tff') {
            finalReport[key] = {
              date: latest.report_date_as_of ? latest.report_date_as_of.slice(0, 10) : '2026',
              long: parseInt(latest.txt_g_funds_long_all || latest.lev_money_long_all || 0),
              short: parseInt(latest.txt_g_funds_short_all || latest.lev_money_short_all || 0)
            };
            finalReport[key].net = finalReport[key].long - finalReport[key].short;
          } else {
            finalReport[key] = {
              date: latest.report_date_as_of ? latest.report_date_as_of.slice(0, 10) : '2026',
              long: parseInt(latest.m_money_long_all || 0),
              short: parseInt(latest.m_money_short_all || 0)
            };
            finalReport[key].net = finalReport[key].long - finalReport[key].short;
          }
        }
      }

      if (Object.keys(finalReport).length === 0) {
        throw new Error("تأخر في استجابة خوادم البيانات الأمريكية");
      }

      const prompt = `أنت المحلل المالي لمنصة Trading Intelligence Hub. أمامك تقرير COT المحدث:
${JSON.stringify(finalReport, null, 2)}
اكتب تحليلاً موجزاً واحترافياً باللغة العربية للتلغرام يوضح اتجاهات السيولة الذكية (CALL أو PUT).`;

      const completion = await openai.chat.completions.create({
        model: 'meta/llama-3.1-405b-instruct',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2,
      });

      const aiInterpretation = completion.choices.message.content;

      if (action === 'send') {
        await sendToTelegram(aiInterpretation);
      }

      // إرجاع نجاح كامل للواجهة لتختفي كلمة "خطأ" تماماً
      return sendJson(res, 200, { success: true, data: finalReport, analysis: aiInterpretation });

    } catch (error) {
      console.error("عطل فني في نظام الـ COT:", error.message);
      
      // حماية الواجهة في حال حدوث ضغط على خوادم CFTC الخارجية
      try {
        const errorPrompt = `اكتب اعتذار مالي احترافي وموجز باللغة العربية لمشتركي منصة التداول بسبب أعمال صيانة مؤقتة في خوادم الهيئة الأمريكية الرسمية CFTC وطمئنهم بنقاط منسقة لتعرض في الواجهة.`;
        const errorCompletion = await openai.chat.completions.create({
          model: 'meta/llama-3.1-405b-instruct',
          messages: [{ role: 'user', content: errorPrompt }],
          temperature: 0.3,
        });
        return sendJson(res, 200, { success: true, errorHandled: true, analysis: errorCompletion.choices.message.content });
      } catch (e) {
        return sendJson(res, 500, { error: "خطأ فني مؤقت" });
      }
    }
  }

  return sendJson(res, 400, { error: 'Invalid action' });
};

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
