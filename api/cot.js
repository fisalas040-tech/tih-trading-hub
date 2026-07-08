const { OpenAI } = require('openai');
const http = require('https');

const openai = new OpenAI({
  apiKey: process.env.NVIDIA_API_KEY,
  baseURL: 'https://nvidia.com',
});

module.exports = async function handler(req, res) {
  const { action } = req.query;

  if (action === 'check' || action === 'analyze') {
    let cotRawData = null;

    try {
      // 1. محاولة جلب البيانات من مصدرك الحالي (افترضنا هنا دالة الجلب الخاصة بك)
      // cotRawData = await fetchYourCotDataFromCFTC(); 
      
      // لنحاكي حدوث الخطأ الحالي الذي يظهر في صورتك:
      throw new Error("فشل الاتصال بمصدر البيانات الخارجي أو الـ API لا يستجيب");

    } catch (fetchError) {
      console.error("عطل في جلب البيانات الخام:", fetchError.message);

      // 2. هنا يتدخل ذكاء NVIDIA لإنقاذ الموقف بدلاً من عرض "خطأ ❌" للمستخدمين!
      try {
        const errorPrompt = `أنت المساعد الذكي لمنصة Trading Intelligence Hub. 
لقد حدث تأخير أو عطل فني مؤقت في جلب أرقام تقرير الـ COT الأخير من الخوادم الأمريكية الرسمية الصادرة عن CFTC.
اكتب رسالة تنبيه واعتذار ذكية واحترافية باللغة العربية موجهة للمشتركين عبر التليجرام والمنصة. طمئنهم أن الفريق يعمل على تحديثها فور صدورها، واذكر لهم أهمية مراقبة مستويات السيولة الحالية بحذر حتى يكتمل التحديث. نسقها بأسلوب مالي جميل باستخدام الإيموجي.`;

        const completion = await openai.chat.completions.create({
          model: 'meta/llama-3.1-405b-instruct',
          messages: [{ role: 'user', content: errorPrompt }],
          temperature: 0.5,
        });

        const fallbackMessage = completion.choices.message.content;

        // إرسال تنبيه الاعتذار الذكي فوراً للمشتركين لضمان استمرارية احترافية المنصة
        await sendToTelegram(fallbackMessage);

        // إرجاع استجابة سليمة للمنصة لإخفاء كلمة "خطأ" وعرض الرسالة الذكية بدلاً منها
        return res.status(200).json({ 
          success: false, 
          errorHandled: true,
          message: fallbackMessage // اعرض هذا المتغير في الواجهة بدلاً من جملة "لا توجد بيانات"
        });

      } catch (aiError) {
        console.error("فشل دمج الذكاء الاصطناعي أيضاً:", aiError.message);
        return res.status(500).json({ error: "عطل فني كلي في النظام" });
      }
    }
  }

  return res.status(400).json({ error: 'Invalid action' });
};

// دالة مساعدة لإرسال البيانات إلى التليجرام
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
