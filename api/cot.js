// api/cot.js
// COT Legacy Report — via CFTC's own Socrata Open Data API (publicreporting.cftc.gov)
// نطاق مختلف تماماً عن www.cftc.gov اللي يحظر Railway — مجاني 100%، بدون API key

const CFTC_BASE = 'https://publicreporting.cftc.gov/resource';

// Dataset IDs الرسمية من CFTC (Legacy Reports)
const DATASETS = {
  futuresOnly: '6dca-aqww',
  combined: 'jun7-fc8e',
};

// خريطة الرموز → جزء من اسم العقد كما يظهر في CFTC (market_and_exchange_names)
const SYMBOL_MAP = {
  US500: 'E-MINI S&P 500',
  SPX: 'E-MINI S&P 500',
  ES: 'E-MINI S&P 500',
  NDX: 'NASDAQ-100 CONSOLIDATED',
  NQ: 'NASDAQ-100 CONSOLIDATED',
  DOW: 'DJIA CONSOLIDATED',
  VIX: 'VIX FUTURES',
  GOLD: 'GOLD',
  DXY: 'USD INDEX',
};

// دالة إرسال JSON محلية — تتجاوز مشكلة استبدال res.json لـ Content-Type header
// (server.js يعيد ضبط الهيدر لـ 'application/json' بدون charset عند استدعاء res.json)
function sendJson(res, statusCode, data) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

async function fetchCOTReport(req, res) {
  try {
    const rawSymbol = (req.query.symbol || 'US500').toUpperCase();
    const contractName = SYMBOL_MAP[rawSymbol];

    if (!contractName) {
      return sendJson(res, 400, {
        success: false,
        error: `الرمز غير مدعوم: ${rawSymbol}`,
        available: Object.keys(SYMBOL_MAP),
      });
    }

    const reportType = req.query.type === 'combined' ? 'combined' : 'futuresOnly';
    const datasetId = DATASETS[reportType];

    const limit = parseInt(req.query.limit, 10) || 26; // آخر 26 أسبوع (~6 أشهر) افتراضياً

    // SoQL query: فلترة باسم العقد + ترتيب تنازلي بالتاريخ + حد أقصى
    // % هنا wildcard حرفي — لا تشفّرها يدوياً، URLSearchParams بيشفّرها صح تلقائياً
    const whereClause = `upper(market_and_exchange_names) like upper('%${contractName}%')`;

    const params = new URLSearchParams({
      $where: whereClause,
      $order: 'report_date_as_yyyy_mm_dd DESC',
      $limit: String(limit),
    });

    const url = `${CFTC_BASE}/${datasetId}.json?${params.toString()}`;

    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`CFTC API error ${response.status}: ${text.slice(0, 200)}`);
    }

    const rows = await response.json();

    if (!Array.isArray(rows) || rows.length === 0) {
      return sendJson(res, 404, {
        success: false,
        error: 'لا توجد بيانات COT لهذا العقد',
        debugUrl: url,
      });
    }

    // تبسيط الحقول المهمة
    const simplified = rows.map((row) => {
      const nonCommLong = parseInt(row.noncomm_positions_long_all, 10) || 0;
      const nonCommShort = parseInt(row.noncomm_positions_short_all, 10) || 0;
      const commLong = parseInt(row.comm_positions_long_all, 10) || 0;
      const commShort = parseInt(row.comm_positions_short_all, 10) || 0;
      const openInterest = parseInt(row.open_interest_all, 10) || 0;

      return {
        date: row.report_date_as_yyyy_mm_dd?.split('T')[0],
        contractName: row.market_and_exchange_names,
        openInterest,
        nonCommLong,
        nonCommShort,
        netPosition: nonCommLong - nonCommShort,
        commLong,
        commShort,
        pctOiLong: row.pct_of_oi_noncomm_long_all
          ? parseFloat(row.pct_of_oi_noncomm_long_all)
          : null,
        pctOiShort: row.pct_of_oi_noncomm_short_all
          ? parseFloat(row.pct_of_oi_noncomm_short_all)
          : null,
      };
    });

    // ترتيب تصاعدي بالتاريخ (الأقدم أولاً) — أفضل للرسم البياني
    simplified.sort((a, b) => new Date(a.date) - new Date(b.date));

    sendJson(res, 200, {
      success: true,
      symbol: rawSymbol,
      contractMatched: simplified[0]?.contractName,
      reportType,
      count: simplified.length,
      lastUpdated: simplified[simplified.length - 1]?.date,
      data: simplified,
    });
  } catch (err) {
    console.error('COT fetch error:', err.message);
    sendJson(res, 500, {
      success: false,
      error: 'فشل جلب بيانات COT من CFTC',
      details: err.message,
    });
  }
}

// تصدير متوافق مع الطريقتين:
// require('./api/cot')(req,res)  أو  const { fetchCOTReport } = require('./api/cot')
module.exports = fetchCOTReport;
module.exports.fetchCOTReport = fetchCOTReport;
