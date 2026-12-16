// Alpaca PAPER trading API only.
const BASE = 'https://paper-api.alpaca.markets/v2';
const DATA = 'https://data.alpaca.markets';
const hdr = () => ({
  'APCA-API-KEY-ID': process.env.ALPACA_KEY,
  'APCA-API-SECRET-KEY': process.env.ALPACA_SECRET,
  'Content-Type': 'application/json'
});

async function req(url, opt = {}) {
  const r = await fetch(url, { ...opt, headers: hdr(), signal: AbortSignal.timeout(12000) });
  const t = await r.text();
  if (!r.ok) { const e = new Error(`alpaca ${r.status} ${url.replace(/\?.*/, '')}: ${t.slice(0, 200)}`); e.status = r.status; throw e; }
  return t ? JSON.parse(t) : null;
}

exports.account = () => req(`${BASE}/account`);
exports.clock = () => req(`${BASE}/clock`);
exports.positions = () => req(`${BASE}/positions`);
exports.position = async s => { try { return await req(`${BASE}/positions/${encodeURIComponent(s)}`); } catch (e) { if (e.status === 404) return null; throw e; } };
exports.asset = async s => { try { return await req(`${BASE}/assets/${encodeURIComponent(s)}`); } catch (e) { if (e.status === 404) return null; throw e; } };
exports.order = (symbol, qty, side) => req(`${BASE}/orders`, {
  method: 'POST',
  body: JSON.stringify({ symbol, qty: String(qty), side, type: 'market', time_in_force: 'day' })
});
exports.getOrder = id => req(`${BASE}/orders/${id}`);
exports.cancelOrder = id => req(`${BASE}/orders/${id}`, { method: 'DELETE' });
exports.openOrders = () => req(`${BASE}/orders?status=open&limit=100`);
exports.history = (period = '1W', timeframe = '15Min') =>
  req(`${BASE}/account/portfolio/history?period=${period}&timeframe=${timeframe}&extended_hours=false`);
exports.latestPrice = async s => {
  const j = await req(`${DATA}/v2/stocks/${encodeURIComponent(s)}/trades/latest?feed=iex`);
  return j && j.trade ? Number(j.trade.p) : null;
};
exports.news = (startISO, token) =>
  req(`${DATA}/v1beta1/news?start=${encodeURIComponent(startISO)}&limit=50&sort=desc&include_content=false${token ? '&page_token=' + encodeURIComponent(token) : ''}`);
