const https = require('https');

const MASSIVE_KEY   = process.env.MASSIVE_API_KEY;
const TRADIER_TOKEN = process.env.TRADIER_TOKEN;
const BASE = 'api.massive.com';
const TRADIER_BASE = 'https://api.tradier.com';

// خريطة الرموز لـ Massive API
const SYMBOLS = {
  US500: { ticker: 'I:SPX',     name: 'S&P 500',      type: 'index'  },
  NDX:   { ticker: 'QQQ',       name: 'Nasdaq 100',   type: 'stock'  },
  GOLD:  { ticker: 'GLD',       name: 'Gold ETF',     type: 'stock'  },
  BTC:   { ticker: 'X:BTCUSD',  name: 'Bitcoin',      type: 'crypto' },
  ETH:   { ticker: 'X:ETHUSD',  name: 'Ethereum',     type: 'crypto' },
  VIX:   { ticker: 'I:VIX',     name: 'VIX',          type: 'index'  },
  DXY:   { ticker: 'C:DXYUSD',  name: 'DXY',          type: 'forex'  },
};

// ✅ رموز Tradier — نستخدمه كمصدر أساسي (حساب حقيقي ممول = بيانات لحظية دقيقة)
// ملاحظة: Tradier وسيط أسهم/خيارات — لا يدعم كريبتو (BTC/ETH) ولا فوركس (DXY)
const TRADIER_SYMBOLS = {
  US500: 'SPY',
  NDX:   'QQQ',
  GOLD:  'GLD',
  VIX:   'VIXY',
};

async function getTradierQuote(symbol) {
  try {
    const r = await fetch(`${TRADIER_BASE}/v1/markets/quotes?symbols=${encodeURIComponent(symbol)}`, {
      headers: { Authorization: `Bearer ${TRADIER_TOKEN}`, Accept: 'application/json' },
    });
    if (!r.ok) return null;
    const data = await r.json();
    const q = data?.quotes?.quote;
    const quote = Array.isArray(q) ? q[0] : q;
    if (!quote || quote.last == null) return null;

    const price = quote.last;
    const prevClose = quote.prevclose ?? null;
    const change = quote.change_percentage ?? (prevClose ? ((price - prevClose) / prevClose) * 100 : 0);
    return { price: +price, change: +change.toFixed(2) };
  } catch (e) { return null; }
}

function fetchMassive(path) {
  return new Promise((resolve, reject) => {
    const url = `https://${BASE}${path}${path.includes('?') ? '&' : '?'}apiKey=${MASSIVE_KEY}`;
    https.get(url, { headers: { 'Accept': 'application/json' } }, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => {
        try { resolve(JSON.parse(d)); }
        catch(e) { reject(new Error('Parse error: ' + d.substring(0, 100))); }
      });
    }).on('error', reject);
  });
}

async function getSnapshot(ticker, type) {
  try {
    let path;
    if (type === 'crypto') {
      path = `/v2/snapshot/locale/global/markets/crypto/tickers/${ticker}`;
    } else if (type === 'forex') {
      path = `/v2/snapshot/locale/global/markets/forex/tickers/${ticker}`;
    } else if (type === 'index') {
      path = `/v3/snapshot?ticker.any_of=${ticker}`;
    } else {
      path = `/v2/snapshot/locale/us/markets/stocks/tickers/${ticker}`;
    }

    const data = await fetchMassive(path);

    let price, change, prevClose;

    const result = data?.ticker || data?.results?.[0] || data?.tickers?.[0];
    if (!result) return null;

    const day = result.day || result.lastQuote || {};
    const prevDay = result.prevDay || {};

    price = result.lastTrade?.p || result.lastQuote?.P || day.c || day.vw || result.value;
    prevClose = prevDay.c || result.prevDayClose;

    if (price && prevClose) {
      change = ((price - prevClose) / prevClose) * 100;
    } else {
      change = result.todaysChangePerc || day.dp || 0;
      if (!price) price = result.lastPrice || 0;
    }

    return { price: +price, change: +change.toFixed(2) };
  } catch(e) {
    return null;
  }
}

function fetchYahooFallback(sym, interval, range) {
  return new Promise((resolve, reject) => {
    https.get({
      hostname: 'query1.finance.yahoo.com',
      path: `/v8/finance/chart/${encodeURIComponent(sym)}?interval=${interval}&range=${range}`,
      headers: { 'User-Agent': 'Mozilla/5.0' }
    }, res => {
      let d = ''; res.on('data', c => d += c);
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch(e) { reject(e); } });
    }).on('error', reject);
  });
}

async function getYahooPrice(sym) {
  try {
    const json = await fetchYahooFallback(sym, '1m', '1d');
    const r = json?.chart?.result?.[0];
    if (!r) return null;
    const price = r.meta.regularMarketPrice;
    const prev = r.meta.chartPreviousClose;
    const change = prev ? ((price - prev) / prev) * 100 : 0;
    return { price: +price, change: +change.toFixed(2) };
  } catch(e) { return null; }
}

const YAHOO_FALLBACK = {
  US500: '^GSPC',
  NDX:   '^NDX',
  GOLD:  'GC=F',
  BTC:   'BTC-USD',
  ETH:   'ETH-USD',
  VIX:   '^VIX',
  DXY:   'DX-Y.NYB',
};

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const markets = {};
  const errors = [];
  const sourcesLog = {};

  await Promise.all(Object.entries(SYMBOLS).map(async ([id, cfg]) => {
    try {
      let result = null;

      // ✅ Tradier أولاً — فقط للرموز المدعومة (أسهم/ETF)
      const tradierSym = TRADIER_SYMBOLS[id];
      if (tradierSym) {
        result = await getTradierQuote(tradierSym);
        if (result) sourcesLog[id] = 'tradier';
      }

      // فشل Tradier أو غير مدعوم → Massive
      if (!result || !result.price) {
        result = await getSnapshot(cfg.ticker, cfg.type);
        if (result) sourcesLog[id] = 'massive';
      }

      // فشل Massive أيضاً → Yahoo Fallback
      if (!result || !result.price) {
        const yahoSym = YAHOO_FALLBACK[id];
        if (yahoSym) {
          result = await getYahooPrice(yahoSym);
          if (result) sourcesLog[id] = 'yahoo-fallback';
        }
      }

      if (result && result.price) {
        markets[id] = { price: result.price, change: result.change };
      } else {
        errors.push(id + ': no data');
      }
    } catch(e) {
      errors.push(id + ': ' + e.message);
      try {
        const yahoSym = YAHOO_FALLBACK[id];
        if (yahoSym) {
          const fb = await getYahooPrice(yahoSym);
          if (fb) { markets[id] = { price: fb.price, change: fb.change }; sourcesLog[id] = 'yahoo-fallback'; }
        }
      } catch(e2) {}
    }
  }));

  const debug = req.query.debug === '1';

  return res.status(200).json({
    ok: true,
    markets,
    source: 'tradier+massive+yahoo-fallback',
    errors: errors.length ? errors : undefined,
    sources: debug ? sourcesLog : undefined,
    ts: Date.now()
  });
};
