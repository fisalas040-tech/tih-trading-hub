// api/cot.js
// COT Report — Leveraged Funds positioning للمؤشرات + Managed Money للذهب
// المصدر: publicreporting.cftc.gov (Socrata) — نطاق منفصل عن www.cftc.gov المحظور على Railway
// يطابق شكل الاستدعاء المتوقع من index.html: action=analyze | action=send

const CFTC_BASE = 'https://publicreporting.cftc.gov/resource';

// TFF Futures Only — للمؤشرات المالية (فيها فئة Leveraged Funds)
const TFF_DATASET = 'gpe5-46if';
// Disaggregated Futures Only — للسلع كالذهب (فئة Managed Money تعادل نفس فكرة LF)
const DISAGG_DATASET = '72hh-3qpy';

// إعدادات الأسواق: المصدر + جزء اسم العقد كما يظهر في CFTC
// ملاحظة مهمة: TFF يسمي عقود المؤشرات "Consolidated" (تجميع للعقد القياسي + E-mini + Micro)
// استخدام "E-MINI" فقط كان يطابق أحياناً عقود فرعية صغيرة بدل العقد الرئيسي المُجمّع
const COT_MARKETS = {
  SP500:   { source: 'tff',    contract: 'S&P 500 CONSOLIDATED' },
  NASDAQ:  { source: 'tff',    contract: 'NASDAQ-100 CONSOLIDATED' },
  DOW:     { source: 'tff',    contract: 'DJIA CONSOLIDATED' },
  DXY:     { source: 'tff',    contract: 'USD INDEX' },
  GOLD:    { source: 'disagg', contract: 'GOLD' },
};

// ─────────────────────────────────────────────
// إرسال JSON مع charset صحيح (يتفادى استبدال server.js لـ Content-Type)
// ─────────────────────────────────────────────
function sendJson(res, statusCode, data) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

// ─────────────────────────────────────────────
// جلب آخر صف لعقد معيّن من dataset معيّن
// ─────────────────────────────────────────────
async function fetchLatestRow(datasetId, contractName) {
  const whereClause = `upper(market_and_exchange_names) like upper('%${contractName}%')`;
  const params = new URLSearchParams({
    $where: whereClause,
    $order: 'report_date_as_yyyy_mm_dd DESC, open_interest_all DESC',
    $limit: '1',
  });
  const targetUrl = `${CFTC_BASE}/${datasetId}.json?${params.toString()}`;

  // سلسلة بدائل: مباشر أولاً (أسرع لو IP مو محظور حالياً)، ثم proxies متعددة كخط دفاع ثاني
  const attempts = [
    { url: targetUrl, viaProxy: false },
    { url: 'https://api.allorigins.win/raw?url=' + encodeURIComponent(targetUrl), viaProxy: true },
    { url: 'https://corsproxy.io/?' + encodeURIComponent(targetUrl), viaProxy: true },
  ];

  let lastError = null;
  for (const attempt of attempts) {
    try {
      const response = await fetch(attempt.url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'TIH-Trading-Hub/1.0 (+https://www.tih-trading.com)',
        },
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`HTTP ${response.status}: ${text.slice(0, 150)}`);
      }
      const rows = await response.json();
      return rows && rows.length ? rows[0] : null;
    } catch (e) {
      lastError = e;
      continue; // جرب البديل التالي
    }
  }
  throw new Error(`فشلت كل المصادر: ${lastError ? lastError.message : 'unknown'}`);
}

// ─────────────────────────────────────────────
// تحليل صف واحد → إشارة + ثقة + مدة متوقعة
// ─────────────────────────────────────────────
function analyzeRow(marketKey, row, source) {
  let long, short, changeLong, changeShort, openInterest, changeOI, reportDate, contractName;

  if (source === 'tff') {
    // ملاحظة: في TFF حقول lev_money بدون لاحقة "_all" (خلافاً لـ open_interest_all)
    long = parseInt(row.lev_money_positions_long, 10) || 0;
    short = parseInt(row.lev_money_positions_short, 10) || 0;
    changeLong = parseInt(row.change_in_lev_money_long, 10) || 0;
    changeShort = parseInt(row.change_in_lev_money_short, 10) || 0;
  } else {
    // disaggregated → Managed Money
    long = parseInt(row.m_money_positions_long_all, 10) || 0;
    short = parseInt(row.m_money_positions_short_all, 10) || 0;
    changeLong = parseInt(row.change_in_m_money_long_all, 10) || 0;
    changeShort = parseInt(row.change_in_m_money_short_all, 10) || 0;
  }

  openInterest = parseInt(row.open_interest_all, 10) || 0;
  changeOI = parseInt(row.change_in_open_interest_all, 10) || 0;
  reportDate = (row.report_date_as_yyyy_mm_dd || '').split('T')[0];
  contractName = row.market_and_exchange_names || marketKey;

  const net = long - short;
  const netChange = changeLong - changeShort;
  const total = long + short;
  const netPct = total > 0 ? (net / total) * 100 : 0;

  // منطق الإشارة: اتجاه Net + هل التغيير الأسبوعي يعزز نفس الاتجاه
  let signal = 'NEUTRAL', signalAr = '⚪ محايد', durationAr = 'لا يوجد انحياز واضح — انتظر تأكيد إضافي';
  const strongThreshold = 10;   // % من الفارق بين Long/Short
  const reinforcing = (net >= 0 && netChange >= 0) || (net < 0 && netChange < 0);

  if (net > 0 && reinforcing) {
    signal = 'CALL';
    signalAr = Math.abs(netPct) >= strongThreshold ? '🟢 CALL — صعودي قوي' : '🟢 CALL — صعودي معتدل';
    durationAr = 'اتجاه أسبوعي صاعد — مناسب لعقود أسبوع إلى أسبوعين';
  } else if (net < 0 && reinforcing) {
    signal = 'PUT';
    signalAr = Math.abs(netPct) >= strongThreshold ? '🔴 PUT — هبوطي قوي' : '🔴 PUT — هبوطي معتدل';
    durationAr = 'اتجاه أسبوعي هابط — مناسب لعقود أسبوع إلى أسبوعين';
  } else {
    signal = 'NEUTRAL';
    signalAr = '⚪ محايد — تغيّر غير حاسم';
    durationAr = 'صناديق التحوط تغيّر مواقفها — يُفضّل الانتظار لتأكيد الأسبوع القادم';
  }

  // ثقة تقريبية: كلما زاد وضوح الانحياز (netPct) وزاد التعزيز الأسبوعي، زادت الثقة
  const changeMagnitudePct = total > 0 ? (Math.abs(netChange) / total) * 100 : 0;
  let confidenceNum = 50 + Math.min(30, Math.abs(netPct) * 0.6) + Math.min(15, changeMagnitudePct * 1.5);
  confidenceNum = Math.max(35, Math.min(95, Math.round(confidenceNum)));

  return {
    market: marketKey,
    contractName,
    reportDate,
    signal,
    signalAr,
    confidence: confidenceNum + '%',
    durationAr,
    lf: { long, short, net, change: netChange },
    oi: { value: openInterest, change: changeOI },
  };
}

// ─────────────────────────────────────────────
// action=analyze — يرجع تحليل كل الأسواق المدعومة
// ─────────────────────────────────────────────
async function handleAnalyze(req, res) {
  const marketKeys = Object.keys(COT_MARKETS);

  const settled = await Promise.allSettled(
    marketKeys.map(async (marketKey) => {
      const cfg = COT_MARKETS[marketKey];
      const datasetId = cfg.source === 'tff' ? TFF_DATASET : DISAGG_DATASET;
      const row = await fetchLatestRow(datasetId, cfg.contract);
      if (!row) throw new Error(`${marketKey}: لا توجد بيانات`);
      return analyzeRow(marketKey, row, cfg.source);
    })
  );

  const results = [];
  const errors = [];
  settled.forEach((s, i) => {
    if (s.status === 'fulfilled') results.push(s.value);
    else errors.push(`${marketKeys[i]}: ${s.reason.message}`);
  });

  if (!results.length) {
    return sendJson(res, 502, {
      ok: false,
      message: 'تعذّر جلب أي بيانات COT من CFTC — ' + errors.join(' | '),
    });
  }

  sendJson(res, 200, {
    ok: true,
    cached: false,
    data: results,
    partialErrors: errors.length ? errors : undefined,
  });
}

// ─────────────────────────────────────────────
// action=send — إرسال ملخص التحليل إلى Telegram
// يستخدم نفس متغيرات البيئة المستخدمة في بقية ملفات alert-*.js
// عدّل أسماء المتغيرات هنا إذا كانت مختلفة عندك
// ─────────────────────────────────────────────
async function sendTelegramMessage(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    throw new Error('TELEGRAM_BOT_TOKEN أو TELEGRAM_CHAT_ID غير مضبوطة في متغيرات البيئة');
  }
  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
  });
  const data = await response.json();
  if (!data.ok) throw new Error(data.description || 'فشل إرسال Telegram');
  return data;
}

function buildTelegramReport(results) {
  const lines = ['📋 <b>تقرير COT الأسبوعي</b>', ''];
  results.forEach((r) => {
    lines.push(`<b>${r.market}</b> (${r.reportDate})`);
    lines.push(`${r.signalAr} — ثقة ${r.confidence}`);
    lines.push(`Long: ${r.lf.long.toLocaleString()} | Short: ${r.lf.short.toLocaleString()} | Net: ${r.lf.net.toLocaleString()}`);
    lines.push('');
  });
  return lines.join('\n');
}

async function handleSend(req, res) {
  try {
    const marketKeys = Object.keys(COT_MARKETS);
    const settled = await Promise.allSettled(
      marketKeys.map(async (marketKey) => {
        const cfg = COT_MARKETS[marketKey];
        const datasetId = cfg.source === 'tff' ? TFF_DATASET : DISAGG_DATASET;
        const row = await fetchLatestRow(datasetId, cfg.contract);
        if (!row) throw new Error('no data');
        return analyzeRow(marketKey, row, cfg.source);
      })
    );
    const results = settled.filter((s) => s.status === 'fulfilled').map((s) => s.value);

    if (!results.length) {
      return sendJson(res, 502, { ok: false, message: 'لا توجد بيانات لإرسالها' });
    }
    const text = buildTelegramReport(results);
    await sendTelegramMessage(text);
    sendJson(res, 200, { ok: true });
  } catch (e) {
    console.error('COT send error:', e.message);
    sendJson(res, 500, { ok: false, message: e.message });
  }
}

// ─────────────────────────────────────────────
// نقطة الدخول الرئيسية
// ─────────────────────────────────────────────
async function cotHandler(req, res) {
  const action = req.query.action || 'analyze';
  try {
    if (action === 'analyze') return await handleAnalyze(req, res);
    if (action === 'send') return await handleSend(req, res);
    return sendJson(res, 400, { ok: false, message: `action غير مدعوم: ${action}` });
  } catch (e) {
    console.error('COT handler error:', e.message);
    sendJson(res, 500, { ok: false, message: e.message });
  }
}

// تصدير متوافق مع require(path)(req,res) المستخدم في server.js
module.exports = cotHandler;
module.exports.fetchCOTReport = cotHandler;
