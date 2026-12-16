exports.sleep = ms => new Promise(r => setTimeout(r, ms));
exports.etDate = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
exports.etStamp = (d = new Date()) =>
  new Date(d).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' }) + ' ET';
exports.istStamp = (d = new Date()) =>
  new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST';

// weekdays strictly after date a, up to and including date b (YYYY-MM-DD)
exports.wdBetween = (a, b) => {
  let n = 0;
  const d = new Date(a + 'T12:00:00Z'), e = new Date(b + 'T12:00:00Z');
  while (d < e) {
    d.setUTCDate(d.getUTCDate() + 1);
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
};
exports.esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
exports.usd = n => (n < 0 ? '-' : '') + '$' + Math.abs(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
exports.pct = (n, d = 2) => (n > 0 ? '+' : '') + (Number(n) || 0).toFixed(d) + '%';
