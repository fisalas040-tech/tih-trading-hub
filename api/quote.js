// api/quote.js
// سعر لحظي آمن عبر Tradier — الواجهة تستدعي هذا الـ endpoint بدل Yahoo مباشرة
// السبب: حماية TRADIER_TOKEN من التعرض بكود الواجهة (لو استُخدم مباشرة من المتصفح)

const TRADIER_TOKEN = process.env.TRADIER_TOKEN;
const TRADIER_BASE  = 'https://api.tradier.com';

// تحويل رموز المنصة الداخلية إلى رموز Tradier الفعلية
const SYMBOL_MAP = {
  'US500': 'SPY',
  'SPX':   'SPY',
  'NDX':   'QQQ',
  'DJI':   'DIA',
  'XAUUSD':'GLD',
  'GOLD':  'GLD',
  'VIX':   'VIXY',
  '^VIX':  'VIXY',
};

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const rawSymbol = (req.query.symbol || '').toUpperCase();
  if (!rawSymbol) return res.status(400).json({ ok: false, error: 'symbol مطلوب' });

  const symbol = SYMBOL_MAP[rawSymbol] || rawSymbol;

  try {
    const r = await fetch(`${TRADIER_BASE}/v1/markets/quotes?symbols=${encodeURIComponent(symbol)}`, {
      headers: { Authorization: `Bearer ${TRADIER_TOKEN}`, Accept: 'application/json' },
    });
    if (!r.ok) {
      return res.status(502).json({ ok: false, error: `Tradier HTTP ${r.status}` });
    }
    const data = await r.json();
    const q = data?.quotes?.quote;
    const quote = Array.isArray(q) ? q[0] : q;

    if (!quote || quote.last == null) {
      return res.status(404).json({ ok: false, error: 'لا يوجد سعر لهذا الرمز' });
    }

    const price = quote.last;
    const prevClose = quote.prevclose ?? null;
    const change = quote.change ?? (prevClose ? price - prevClose : 0);
    const changePercent = quote.change_percentage ?? (prevClose ? (change / prevClose) * 100 : 0);

    res.setHeader('Cache-Control', 's-maxage=5, stale-while-revalidate=10');
    return res.status(200).json({
      ok: true,
      symbol: rawSymbol,
      mappedTo: symbol,
      price: +price,
      change: +(+change).toFixed(2),
      changePercent: +(+changePercent).toFixed(2),
      high: quote.high ?? null,
      low: quote.low ?? null,
      open: quote.open ?? null,
      volume: quote.volume ?? null,
      prevClose,
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
};
