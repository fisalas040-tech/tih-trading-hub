// api/test-tradier.js
// Disabled. This was a debug endpoint with a hardcoded credential; it must
// not be reachable in production. Use api/tradier.js (env-based token) or a
// local script that is never deployed.
module.exports = async (req, res) => {
  return res.status(410).json({ ok: false, error: 'This debug endpoint is disabled' });
};
