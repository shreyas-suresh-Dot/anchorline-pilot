// Public news + filings: Alpaca News API and SEC EDGAR 8-K current-events feed.
const A = require('./alpaca');
let tickerMap = null;
const SEC_UA = { 'User-Agent': 'AnchorlinePilot/1.0 research-bot' };

async function alpacaItems(sinceISO) {
  const out = []; let tok = null;
  for (let p = 0; p < 6; p++) {
    const r = await A.news(sinceISO, tok);
    out.push(...(r.news || []));
    tok = r.next_page_token;
    if (!tok) break;
  }
  return out.map(n => ({
    id: 'a' + n.id,
    source: 'alpaca:' + String(n.source || 'unknown').toLowerCase(),
    headline: n.headline || '',
    summary: (n.summary || '').replace(/\s+/g, ' ').slice(0, 400),
    url: n.url || '',
    symbols: n.symbols || [],
    time: n.created_at
  }));
}

const strip = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

async function secItems() {
  try {
    if (!tickerMap) {
      const j = await (await fetch('https://www.sec.gov/files/company_tickers.json', { headers: SEC_UA, signal: AbortSignal.timeout(8000) })).json();
      tickerMap = {};
      for (const k in j) tickerMap[String(j[k].cik_str).padStart(10, '0')] = j[k].ticker;
    }
    const x = await (await fetch('https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K&company=&dateb=&owner=include&start=0&count=80&output=atom', { headers: SEC_UA, signal: AbortSignal.timeout(8000) })).text();
    const items = [];
    for (const e of x.split('<entry>').slice(1)) {
      const cik = (/\((\d{10})\)/.exec((/<title>([^<]*)<\/title>/.exec(e) || [])[1] || '') || [])[1];
      const sym = cik && tickerMap[cik];
      if (!sym) continue;
      const title = strip((/<title>([^<]*)<\/title>/.exec(e) || [])[1] || '');
      const link = (/<link[^>]*href="([^"]+)"/.exec(e) || [])[1] || '';
      const sum = strip((/<summary[^>]*>([\s\S]*?)<\/summary>/.exec(e) || [])[1] || '');
      const upd = (/<updated>([^<]*)</.exec(e) || [])[1] || new Date().toISOString();
      const id = (/<id>([^<]*)</.exec(e) || [])[1] || link;
      if (!/Item (1\.01|1\.02|2\.01|2\.02|2\.03|3\.01|5\.01|5\.02|7\.01|8\.01)/.test(sum)) continue;
      items.push({ id: 's' + id, source: 'sec:8-K', headline: `SEC 8-K filing: ${title}`, summary: sum.slice(0, 400), url: link, symbols: [sym], time: upd });
    }
    return items.slice(0, 25);
  } catch (e) { return []; }
}

async function fetchAll(sinceISO) {
  const [a, s] = await Promise.all([alpacaItems(sinceISO).catch(() => []), secItems()]);
  return [...a, ...s];
}
module.exports = { fetchAll };
