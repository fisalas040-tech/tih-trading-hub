const { OpenAI } = require('openai');
const http = require('https'); // لإرسال التقارير الذكية إلى التليجرام

const openai = new OpenAI({
  apiKey: process.env.NVIDIA_API_KEY,
  baseURL: 'https://nvidia.com',
});

module.exports = async function handler(req, res) {
  const { action } = req.query;

  if (action === 'cron-check') {
    try {
      // 1. جلب ملخص أرقام الأداء الرقمي لمنصتك (أرقام افتراضية كمثال لبياناتك)
      const performanceData = {
        totalSignals: 42,
        winRate: "78.5%",
        topAsset: "NVDA (Call Option)",
        totalPremiumTracked: "$4.2M",
        marketSummary: "تدفق سيولة شرائية مكثفة على قطاع أشباه الموصلات وتراجع في عقود التحوط للمؤشرات"
      };

      // 2. صياغة التوجيه لـ NVIDIA لصناعة التقرير اليومي الفاخر
      const prompt = `أنت المحلل الذكي لمنصة Trading Intelligence Hub. 
قم بصياغة تقرير أداء مالي احترافي وموجز ومحفز للمشتركين باللغة العربية بناءً على إحصائيات التداول التالية:
${JSON.stringify(performanceData, null, 2)}
اجعل الأسلوب منسقاً بشكل رائع ومناسباً للقراءة السريعة عبر تطبيق تلغرام باستخدام الرموز التعبيرية والخطوط العريضة.`;

      // 3. استدعاء نموذج Llama 3.1 فائق الذكاء من NVIDIA Build
      const completion = await openai.chat.completions.create({
        model: 'meta/llama-3.1-405b-instruct',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.3,
      });

      const aiReport = completion.choices.message.content;

      // 4. إرسال التقرير الذكي مباشرة إلى قناة التليجرام الخاصة بالمنصة
      const TELEGRAM_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
      const CHAT_ID = process.env.TELEGRAM_CHAT_ID;

      if (TELEGRAM_TOKEN && CHAT_ID) {
        const telegramUrl = `https://telegram.org{TELEGRAM_TOKEN}/sendMessage`;
        const payload = JSON.stringify({
          chat_id: CHAT_ID,
          text: aiReport,
          parse_mode: 'Markdown'
        });

        const telegramReq = http.request(telegramUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload)
          }
        });
        telegramReq.write(payload);
        telegramReq.end();
      }

      return res.status(200).json({ success: true, message: "تم توليد وإرسال التقرير الذكي بنجاح!" });

    } catch (error) {
      console.error("NVIDIA Performance Cron Error:", error.message);
      return res.status(500).json({ error: error.message });
    }
  }

  return res.status(400).json({ error: 'Invalid action' });
};
