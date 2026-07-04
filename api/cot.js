// api/cot.js - تقرير التزامات المتداولين (COT) من CFTC

// إعدادات التليجرام من متغيرات البيئة
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;

// معرفات مجموعات بيانات COT
const COT_DATASETS = {
    legacy: 'yjak-hhbj',           // ✅ تم التحديث بالمعرف الصحيح
    'legacy-combined': 'xxxx-xxxx', // استبدل عند الحصول على المعرف
    disaggregated: 'yyyy-yyyy',    // استبدل عند الحصول على المعرف
    financial: 'zzzz-zzzz'         // استبدل عند الحصول على المعرف
};

// رموز السلع الشائعة
const COMMODITY_SYMBOLS = {
    'GOLD': 'GC',
    'SILVER': 'SI',
    'WTI': 'CL',
    'BRENT': 'BB',
    'SP500': 'ES',
    'NASDAQ': 'NQ',
    'DOW': 'YM',
    'CORN': 'C',
    'WHEAT': 'W',
    'SOYBEAN': 'S',
    'COPPER': 'HG',
    'NATURALGAS': 'NG',
    'EURO': 'EC',
    'GBP': 'BP',
    'JPY': 'JY',
    'AUD': 'AD',
    'CAD': 'CD',
    'CHF': 'SF'
};

// ==============================================
// دوال مساعدة
// ==============================================

function formatNumber(num) {
    if (num === undefined || num === null || isNaN(num)) return '0';
    return Number(num).toLocaleString();
}

function calculateNetPosition(data) {
    let long = 0, short = 0;
    
    if (data.noncomm_long !== undefined) {
        long = Number(data.noncomm_long) || 0;
        short = Number(data.noncomm_short) || 0;
    } else if (data.producer_long !== undefined) {
        long = Number(data.producer_long) || 0;
        short = Number(data.producer_short) || 0;
    } else if (data.long_positions !== undefined) {
        long = Number(data.long_positions) || 0;
        short = Number(data.short_positions) || 0;
    } else {
        return null;
    }
    
    return long - short;
}

// ==============================================
// الدوال الأساسية
// ==============================================

async function fetchCOTData(identifier, filters = {}) {
    const baseUrl = `https://publicreporting.cftc.gov/resource/${identifier}.json`;
    const queryParams = new URLSearchParams();
    
    if (filters.commodity) {
        queryParams.append('commodity_name', filters.commodity);
    }
    if (filters.symbol) {
        queryParams.append('market_code', filters.symbol);
    }
    queryParams.append('$limit', filters.limit || '10');
    queryParams.append('$order', 'report_date DESC');
    
    if (filters.days_back) {
        const date = new Date();
        date.setDate(date.getDate() - filters.days_back);
        const dateStr = date.toISOString().split('T')[0];
        queryParams.append('report_date', `>= ${dateStr}`);
    }
    
    const url = `${baseUrl}?${queryParams.toString()}`;
    console.log(`📡 [COT] جلب البيانات من: ${url}`);
    
    try {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        const data = await response.json();
        console.log(`✅ [COT] تم جلب ${data.length} سجل`);
        return data;
    } catch (error) {
        console.error('❌ [COT] خطأ في جلب البيانات:', error);
        throw error;
    }
}

function formatCOTMessage(data, marketKey) {
    if (!data || data.length === 0) {
        return `⚠️ لا توجد بيانات متاحة لـ ${marketKey}`;
    }
    
    const latest = data[0];
    let message = `📊 *تقرير COT - ${marketKey}*\n`;
    message += `📅 التاريخ: ${latest.report_date || 'غير متوفر'}\n`;
    if (latest.release_date) {
        message += `🔄 النشر: ${latest.release_date}\n`;
    }
    message += `🔹━━━━━━━━━━━━━━━━━━━━━━🔹\n\n`;
    
    message += `📌 *السلعة*: ${latest.commodity_name || latest.asset_name || 'غير محدد'}\n`;
    if (latest.market_code) {
        message += `🏷️ *الرمز*: ${latest.market_code}\n`;
    }
    message += `\n📈 *مراكز المتداولين*\n`;
    message += `🔹━━━━━━━━━━━━━━━━━━━━━━🔹\n`;
    
    // التقارير التقليدية (Legacy)
    if (latest.noncomm_long !== undefined) {
        message += `\n*مضاربين (غير تجاري)*:\n`;
        message += `   شراء: ${formatNumber(latest.noncomm_long)}\n`;
        message += `   بيع: ${formatNumber(latest.noncomm_short)}\n`;
        if (latest.noncomm_spread) {
            message += `   فروق: ${formatNumber(latest.noncomm_spread)}\n`;
        }
        
        message += `\n*تحوط (تجاري)*:\n`;
        message += `   شراء: ${formatNumber(latest.comm_long)}\n`;
        message += `   بيع: ${formatNumber(latest.comm_short)}\n`;
        
        if (latest.total_long || latest.total_short) {
            message += `\n*إجمالي*:\n`;
            message += `   شراء: ${formatNumber(latest.total_long)}\n`;
            message += `   بيع: ${formatNumber(latest.total_short)}\n`;
        }
    }
    // التقارير المفصلة (Disaggregated)
    else if (latest.producer_long !== undefined) {
        message += `\n*منتجون/تجار*:\n`;
        message += `   شراء: ${formatNumber(latest.producer_long)}\n`;
        message += `   بيع: ${formatNumber(latest.producer_short)}\n`;
        
        message += `\n*متداولو مبادلات*:\n`;
        message += `   شراء: ${formatNumber(latest.swap_long)}\n`;
        message += `   بيع: ${formatNumber(latest.swap_short)}\n`;
        
        message += `\n*أموال مدارة*:\n`;
        message += `   شراء: ${formatNumber(latest.money_manager_long)}\n`;
        message += `   بيع: ${formatNumber(latest.money_manager_short)}\n`;
    }
    // صيغة عامة
    else if (latest.long_positions !== undefined) {
        message += `\n*مراكز شراء*: ${formatNumber(latest.long_positions)}\n`;
        message += `*مراكز بيع*: ${formatNumber(latest.short_positions)}\n`;
    }
    
    const netPosition = calculateNetPosition(latest);
    if (netPosition !== null) {
        const direction = netPosition > 0 ? '🟢 شراء (طويل)' : netPosition < 0 ? '🔴 بيع (قصير)' : '⚪ محايد';
        message += `\n⚖️ *صافي المركز*: ${direction}\n`;
        message += `   (${Math.abs(netPosition).toLocaleString()} عقد)`;
    }
    
    return message;
}

async function sendTelegramAlert(message) {
    if (!BOT_TOKEN || !CHAT_ID) {
        console.log('⚠️ [COT] تخطي إرسال التليجرام');
        return { success: false, error: 'Missing credentials' };
    }
    
    try {
        const url = `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`;
        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chat_id: CHAT_ID,
                text: message,
                parse_mode: 'Markdown'
            })
        });
        
        if (!response.ok) {
            throw new Error(`Telegram API error: ${response.status}`);
        }
        console.log('✅ [COT] تم إرسال الرسالة إلى تليجرام');
        return { success: true };
    } catch (error) {
        console.error('❌ [COT] خطأ في إرسال رسالة تليجرام:', error);
        return { success: false, error: error.message };
    }
}

// ==============================================
// الدالة الرئيسية - المُصَدَّرة
// ==============================================

module.exports = async function handler(req, res) {
    try {
        const { action, market, type, days, send_telegram } = req.query || {};
        
        const marketKey = (market || 'SP500').toUpperCase();
        const reportType = type || 'legacy';
        const daysBack = parseInt(days) || 7;
        const shouldSendTelegram = send_telegram === 'true';
        
        console.log(`🔍 [COT] طلب: market=${marketKey}, type=${reportType}, action=${action || 'default'}`);
        
        // التحقق من المعرف
        const identifier = COT_DATASETS[reportType];
        if (!identifier || identifier === 'xxxx-xxxx' || identifier === 'yyyy-yyyy' || identifier === 'zzzz-zzzz') {
            return res.json({
                success: false,
                error: `معرف مجموعة البيانات غير صحيح لنوع التقرير '${reportType}'. يرجى تحديث COT_DATASETS.`
            });
        }
        
        // جلب البيانات
        const data = await fetchCOTData(identifier, {
            symbol: COMMODITY_SYMBOLS[marketKey],
            commodity: marketKey,
            days_back: daysBack,
            limit: action === 'latest' ? 1 : 5
        });
        
        // معالجة الإجراءات
        if (action === 'latest') {
            if (!data || data.length === 0) {
                return res.json({
                    success: false,
                    error: `لم يتم العثور على بيانات لـ ${marketKey}`
                });
            }
            const latest = data[0];
            const netPosition = calculateNetPosition(latest);
            
            return res.json({
                success: true,
                market: marketKey,
                report_type: reportType,
                report_date: latest.report_date,
                commodity: latest.commodity_name || latest.asset_name,
                market_code: latest.market_code,
                net_position: netPosition,
                net_position_direction: netPosition > 0 ? 'شراء (طويل)' : netPosition < 0 ? 'بيع (قصير)' : 'محايد',
                data: latest
            });
        }
        
        if (action === 'telegram') {
            const message = formatCOTMessage(data, marketKey);
            const telegramResult = await sendTelegramAlert(message);
            
            return res.json({
                success: telegramResult.success,
                market: marketKey,
                report_type: reportType,
                telegram: telegramResult,
                report: message
            });
        }
        
        if (action === 'list') {
            return res.json({
                success: true,
                supported_commodities: Object.keys(COMMODITY_SYMBOLS),
                total: Object.keys(COMMODITY_SYMBOLS).length,
                example: '/api/cot?market=SP500&type=legacy'
            });
        }
        
        // الإجراء الافتراضي
        const message = formatCOTMessage(data, marketKey);
        let telegramResult = null;
        if (shouldSendTelegram) {
            telegramResult = await sendTelegramAlert(message);
        }
        
        res.json({
            success: true,
            market: marketKey,
            report_type: reportType,
            records_count: data.length,
            data: data,
            formatted_message: message,
            telegram: telegramResult
        });
        
    } catch (error) {
        console.error('❌ [COT] خطأ:', error.message);
        res.status(500);
        res.json({
            success: false,
            error: error.message
        });
    }
};
