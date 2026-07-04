// api/cot.js - تقرير التزامات المتداولين (COT) من CFTC

// ==============================================
// المعرفات الصحيحة لمجموعات بيانات COT
// ==============================================
const COT_DATASETS = {
    'legacy': '6dca-aqww',              // Legacy - Futures Only
    'legacy-combined': 'jun7-fc8e',     // Legacy - Combined
    'disaggregated': '72hh-3qpy',       // Disaggregated - Futures Only
    'disaggregated-combined': 'kh3c-gbw2', // Disaggregated - Combined
    'tff': 'gpe5-46if',                 // TFF - Futures Only
    'tff-combined': 'yw9f-hn96',        // TFF - Combined
    'cit': '4zgm-a668'                  // Supplemental - CIT
};

// ==============================================
// رموز السلع الشائعة
// ==============================================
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
    
    // Legacy reports
    if (data.noncomm_positions_long_all !== undefined) {
        long = Number(data.noncomm_positions_long_all) || 0;
        short = Number(data.noncomm_positions_short_all) || 0;
    }
    // Disaggregated reports
    else if (data.prod_merc_positions_long !== undefined) {
        long = Number(data.prod_merc_positions_long) || 0;
        short = Number(data.prod_merc_positions_short) || 0;
    }
    // TFF reports
    else if (data.dealer_positions_long_all !== undefined) {
        long = Number(data.dealer_positions_long_all) || 0;
        short = Number(data.dealer_positions_short_all) || 0;
    }
    else {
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
        queryParams.append('cftc_contract_market_code', filters.symbol);
    }
    queryParams.append('$limit', filters.limit || '10');
    queryParams.append('$order', 'report_date_as_yyyy_mm_dd DESC');
    
    if (filters.days_back) {
        const date = new Date();
        date.setDate(date.getDate() - filters.days_back);
        const dateStr = date.toISOString().split('T')[0];
        queryParams.append('report_date_as_yyyy_mm_dd', `>= ${dateStr}`);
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
    message += `📅 التاريخ: ${latest.report_date_as_yyyy_mm_dd || 'غير متوفر'}\n`;
    message += `🔹━━━━━━━━━━━━━━━━━━━━━━🔹\n\n`;
    
    message += `📌 *السلعة*: ${latest.commodity_name || latest.contract_market_name || 'غير محدد'}\n`;
    if (latest.cftc_contract_market_code) {
        message += `🏷️ *الرمز*: ${latest.cftc_contract_market_code}\n`;
    }
    message += `\n📈 *مراكز المتداولين*\n`;
    message += `🔹━━━━━━━━━━━━━━━━━━━━━━🔹\n`;
    
    // Legacy reports
    if (latest.noncomm_positions_long_all !== undefined) {
        const netPos = (Number(latest.noncomm_positions_long_all) || 0) - (Number(latest.noncomm_positions_short_all) || 0);
        message += `\n*مضاربين (غير تجاري)*:\n`;
        message += `   شراء: ${formatNumber(latest.noncomm_positions_long_all)}\n`;
        message += `   بيع: ${formatNumber(latest.noncomm_positions_short_all)}\n`;
        if (latest.noncomm_postions_spread_all) {
            message += `   فروق: ${formatNumber(latest.noncomm_postions_spread_all)}\n`;
        }
        message += `   صافي: ${netPos > 0 ? '🟢 شراء' : '🔴 بيع'} (${Math.abs(netPos).toLocaleString()})\n`;
        
        message += `\n*تحوط (تجاري)*:\n`;
        message += `   شراء: ${formatNumber(latest.comm_positions_long_all)}\n`;
        message += `   بيع: ${formatNumber(latest.comm_positions_short_all)}\n`;
    }
    // Disaggregated reports
    else if (latest.prod_merc_positions_long !== undefined) {
        message += `\n*منتجون/تجار*:\n`;
        message += `   شراء: ${formatNumber(latest.prod_merc_positions_long)}\n`;
        message += `   بيع: ${formatNumber(latest.prod_merc_positions_short)}\n`;
        
        message += `\n*متداولو مبادلات*:\n`;
        message += `   شراء: ${formatNumber(latest.swap_positions_long_all)}\n`;
        message += `   بيع: ${formatNumber(latest.swap__positions_short_all)}\n`;
        
        message += `\n*أموال مدارة*:\n`;
        message += `   شراء: ${formatNumber(latest.m_money_positions_long_all)}\n`;
        message += `   بيع: ${formatNumber(latest.m_money_positions_short_all)}\n`;
    }
    // TFF reports
    else if (latest.dealer_positions_long_all !== undefined) {
        message += `\n*وسطاء/تجار*:\n`;
        message += `   شراء: ${formatNumber(latest.dealer_positions_long_all)}\n`;
        message += `   بيع: ${formatNumber(latest.dealer_positions_short_all)}\n`;
        
        message += `\n*مديرو أصول*:\n`;
        message += `   شراء: ${formatNumber(latest.asset_mgr_positions_long)}\n`;
        message += `   بيع: ${formatNumber(latest.asset_mgr_positions_short)}\n`;
        
        message += `\n*صناديق مرفوعة*:\n`;
        message += `   شراء: ${formatNumber(latest.lev_money_positions_long)}\n`;
        message += `   بيع: ${formatNumber(latest.lev_money_positions_short)}\n`;
    }
    
    return message;
}

// ==============================================
// الدالة الرئيسية - المُصَدَّرة
// ==============================================

module.exports = async function handler(req, res) {
    try {
        const { action, market, type, days } = req.query || {};
        
        const marketKey = (market || 'SP500').toUpperCase();
        const reportType = type || 'legacy';
        const daysBack = parseInt(days) || 7;
        
        console.log(`🔍 [COT] طلب: market=${marketKey}, type=${reportType}, action=${action || 'default'}`);
        
        // التحقق من المعرف
        const identifier = COT_DATASETS[reportType];
        if (!identifier) {
            return res.json({
                success: false,
                error: `نوع التقرير '${reportType}' غير مدعوم. الأنواع المدعومة: ${Object.keys(COT_DATASETS).join(', ')}`
            });
        }
        
        // action = list
        if (action === 'list') {
            return res.json({
                success: true,
                supported_commodities: Object.keys(COMMODITY_SYMBOLS),
                supported_reports: Object.keys(COT_DATASETS),
                example: '/api/cot?market=SP500&type=legacy'
            });
        }
        
        // جلب البيانات
        const data = await fetchCOTData(identifier, {
            symbol: COMMODITY_SYMBOLS[marketKey],
            commodity: marketKey,
            days_back: daysBack,
            limit: action === 'latest' ? 1 : 5
        });
        
        // action = latest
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
                report_date: latest.report_date_as_yyyy_mm_dd,
                commodity: latest.commodity_name || latest.contract_market_name,
                market_code: latest.cftc_contract_market_code,
                net_position: netPosition,
                data: latest
            });
        }
        
        // الإجراء الافتراضي
        const message = formatCOTMessage(data, marketKey);
        
        // إرسال إلى تليجرام إذا طُلب
        if (req.query.send_telegram === 'true') {
            const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
            const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
            if (BOT_TOKEN && CHAT_ID) {
                try {
                    const url = `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`;
                    await fetch(url, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            chat_id: CHAT_ID,
                            text: message,
                            parse_mode: 'Markdown'
                        })
                    });
                    console.log('✅ [COT] تم إرسال الرسالة إلى تليجرام');
                } catch (e) {
                    console.error('❌ [COT] خطأ في إرسال تليجرام:', e);
                }
            }
        }
        
        res.json({
            success: true,
            market: marketKey,
            report_type: reportType,
            records_count: data.length,
            data: data,
            formatted_message: message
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
