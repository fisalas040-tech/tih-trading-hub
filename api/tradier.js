// api/tradier.js
// Uses the built-in fetch available in Node 18+.
// The token comes from the environment only; there is no fallback value.
const TRADIER_TOKEN = process.env.TRADIER_TOKEN;

module.exports = async (req, res) => {
  if (!TRADIER_TOKEN) {
    return res.status(503).json({ ok: false, error: 'TRADIER_TOKEN is not configured' });
  }

  const symbol = String(req.query.symbol || 'SPY').toUpperCase();
  if (!/^[A-Z0-9.^=_-]{1,15}$/.test(symbol)) {
    return res.status(400).json({ ok: false, error: 'Invalid symbol' });
  }

  try {
    const url = `https://api.tradier.com/v1/markets/options/chains?symbol=${encodeURIComponent(symbol)}`;
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${TRADIER_TOKEN}`,
        Accept: 'application/json',
        'User-Agent': 'TIH-Trading-Hub/2.0',
      },
    });

    if (!response.ok) {
      console.error(`Tradier request failed: HTTP ${response.status}`);
      return res.status(502).json({ ok: false, error: 'Upstream request failed' });
    }

    const data = await response.json();
    return res.json({ ok: true, data: data.options || {} });
  } catch (error) {
    console.error('Tradier error:', error.message);
    return res.status(502).json({ ok: false, error: 'Upstream request failed' });
  }
};
