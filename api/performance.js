// api/performance.js
// Disabled until it reads real, recorded performance.
//
// The previous version generated a subscriber report from hardcoded
// placeholder statistics (win rate, totals, market summary) and sent it to
// Telegram. Publishing invented performance figures is not acceptable, so
// this endpoint now fails closed instead of producing a report.
//
// To re-enable: compute the figures from the recorded signal history
// (e.g. the Upstash performance keys used by the alert modules), include
// fees, and only then format/send the report.
module.exports = async function handler(req, res) {
  return res.status(501).json({
    ok: false,
    error: 'Performance reporting is disabled until it is connected to real recorded data',
  });
};
