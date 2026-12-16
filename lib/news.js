// Public news + filings: Alpaca News API, SEC EDGAR 8-K current-events feed, Business Wire press releases.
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

// Company press releases (Business Wire). Only releases that name a US-listed ticker, e.g. "(NYSE: ABC)".
const BW = 'https://feed.businesswire.com/rss/home/?rss=G1QFDERJXkJeEFtRWA==';
const TICK = /\((?:NYSE|NASDAQ|Nasdaq|NYSE American|NYSE Arca|Cboe)\s*:\s*([A-Z]{1,5})\)/g;
async function bwItems(sinceISO) {
  try {
    const x = await (await fetch(BW, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AnchorlinePilot/1.0)' }, signal: AbortSignal.timeout(8000) })).text();
    const items = [];
    for (const e of x.split('<item>').slice(1)) {
      const tag = t => strip(((new RegExp(`<${t}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${t}>`)).exec(e) || [])[1] || '');
      const title = tag('title'), desc = tag('description'), link = tag('link');
      const time = new Date(tag('pubDate') || Date.now()).toISOString();
      if (time < sinceISO || !link) continue;
      const syms = [...new Set([...(title + ' ' + desc).matchAll(TICK)].map(m => m[1]))];
      if (!syms.length) continue;
      items.push({ id: 'b' + (tag('guid') || link), source: 'businesswire', headline: title, summary: desc.slice(0, 400), url: link, symbols: syms, time });
    }
    return items;
  } catch (e) { return []; }
}

async function fetchAll(sinceISO) {
  const [a, s, b] = await Promise.all([alpacaItems(sinceISO).catch(() => []), secItems(), bwItems(sinceISO)]);
  return [...a, ...s, ...b];
}
module.exports = { fetchAll };
