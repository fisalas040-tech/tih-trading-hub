const { OpenAI } = require('openai');

// تهيئة الاتصال وقراءة المفتاح السري الذي وضعته في Railway تلقائياً
const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY, 
});

/**
 * دالة لتوليد سطر ذكي لتقرير الـ COT
 */
async function generateCotInsight(symbol, netLong, netShort, changePercent) {
    try {
        const prompt = `أنت محلل كمي خبير في الأسواق الأمريكية وتدفقات السيولة الذكية. 
بناءً على أرقام تقرير الـ COT لـ (${symbol}) للأسبوع الحالي:
- صافي عقود الشراء لصناديق التحوط: ${netLong}
- صافي عقود البيع: ${netShort}
- نسبة التغير عن الأسبوع الماضي: ${changePercent}%

اكتب سطرًا تنفيذيًا واحدًا ومباشرًا باللغة العربية الفصيحة، يفسر للمتداول العربي ماذا تفعل السيولة الذكية والاتجاه المتوقع بدقة ودون أي مقدمات أو تكرار للأرقام بالإنجليزية.`;

        const response = await openai.chat.completions.create({
            model: "gpt-4o-mini", // نموذج سريع جداً، ذكي بالعربي، وتكلفته شبه معدومة
            messages: [{ role: "user", content: prompt }],
            max_tokens: 150,
            temperature: 0.5
        });

        return response.choices[0].message.content.trim();
    } catch (error) {
        console.error("خطأ في توليد تحليل COT:", error);
        return "فشل تحديث رادار السيولة الذكية مؤقتاً.";
    }
}

/**
 * دالة لتوليد سطر ذكي لخريطة الـ GEX
 */
async function generateGexInsight(symbol, currentPrice, gammaFlipPrice, majorWall) {
    try {
        const prompt = `أنت خبير في هيكلة السوق الأمريكية ومستويات الغاما (GEX).
بيانات سهم (${symbol}) الحالية:
- السعر الحالي: ${currentPrice}
- مستوى الـ Gamma Flip (HVL): ${gammaFlipPrice}
- الجدار الدفاعي الأقوى (Call/Put Wall): ${majorWall}

اكتب سطرًا تشغيليًا ومباشرًا واحدًا باللغة العربية الفصيحة يشرح للمتداول طبيعة حركة السعر القادمة بناءً على تمركزه من مستويات الغاما دون أي مقدمات ترحيبية أو تكرار جامد للأرقام المذكورة.`;

        const response = await openai.chat.completions.create({
            model: "gpt-4o-mini",
            messages: [{ role: "user", content: prompt }],
            max_tokens: 150,
            temperature: 0.5
        });

        return response.choices[0].message.content.trim();
    } catch (error) {
        console.error("خطأ في توليد تحليل GEX:", error);
        return "فشل تحديث مراقب صناع السوق مؤقتاً.";
    }
}

module.exports = {
    generateCotInsight,
    generateGexInsight
};
