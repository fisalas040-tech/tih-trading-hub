const { OpenAI } = require('openai');
const http = require('https');

// إعداد الاتصال بـ NVIDIA Build API
const openai = new OpenAI({
  apiKey: process.env.NVIDIA_API_KEY,
  baseURL: 'https://nvidia.com',
});

module.exports = async function handler(req, res) {
  const { action } = req.query;

  // التحقق من أن الاستدعاء قادم من المهام المجدولة أو طلب تحليل
  if (action === 'check' || action === 'analyze') {
    try {
      // 1. بيانات COT الخام (مثال للبيانات الرقمية التي تجلبها منصتك تلقائياً)
      const cotRawData = {
        reportDate: "التقرير الأخير للهيئة الأمريكية",
        gold: { leveragedLongs: 145000, leveragedShorts: 23000, netPosition: "+122,000 (صعودي مكثف)" },
        nasdaq100: { leveragedLongs: 32000, leveragedShorts: 48000, netPosition: "-16,000 (بيعي تراجعي)" },
        usDollarIndex: { leveragedLongs: 22000, leveragedShorts: 19000, netPosition: "+3,000 (حيادي يميل للصعود)" }
      };

      // 2. صياغة التوجيه الاحترافي لذكاء NVIDIA المالي
      const prompt = `أنت الخبير الاقتصادي والمحلل المالي لمنصة Trading Intelligence Hub.
أمامك البيانات الرقمية الخام لتقرير التزام المتداولين (COT Report) الأخير الصادر عن هيئة CFTC الأمريكية:
${JSON.stringify(cotRawData, null, 2)}

المطلوب منك:
1. صياغة تقرير تحليلي احترافي باللغة العربية يشرح للمتداولين أين تضع الصناديق الاستثمارية الكبرى (Leveraged Funds) أموالها الآن.
2. تفسير ماذا يعني هذا التمركز لكل من (الذهب، ناسداك، والدولار) للأيام القادمة.
3. نسّق التقرير ليكون جذاباً وسهل القراءة عبر Telegram باستخدام نقاط واضحة وعناوين عريضة وإيموجي مالي مناسب.`;

      // 3. استدعاء نموذج الذكاء الاصطناعي من NVIDIA
      const completion = await openai.chat.completions.create({
        model: 'meta/llama-3.1-405b-instruct',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2, // درجة منخفضة لضمان الدقة المالية وعدم التخريف
        max_tokens: 1200,
      });

      const aiCotAnalysis = completion.choices.message.content;

      // 4. إرسال التقرير التحليلي النهائي تلقائياً لقناتك على التليجرام
      const TELEGRAM_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
      const CHAT_ID = process.env.TELEGRAM_CHAT_ID;

      if (TELEGRAM_TOKEN && CHAT_ID) {
        const telegramUrl = `https://telegram.org{TELEGRAM_TOKEN}/sendMessage`;
        const payload = JSON.stringify({
          chat_id: CHAT_ID,
          text: aiCotAnalysis,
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

      return res.status(200).json({ 
        success: true, 
        message: "تم تحليل تقرير COT بنجاح بواسطة NVIDIA وإرساله للتليجرام!" 
      });

    } catch (error) {
      console.error("NVIDIA COT Integration Error:", error.message);
      return res.status(500).json({ error: error.message });
    }
  }

  return res.status(400).json({ error: 'Invalid action' });
};
