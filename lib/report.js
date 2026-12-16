const A = require('./alpaca');
const db = require('./db');
const mail = require('./mail');
const R = require('./rules');
const U = require('./util');

async function buildReport({ final = false } = {}) {
  const rules = await R.getRules();
  const reports = await db.list('reports');
  const lastTs = reports.length ? reports.map(r => r.ts).sort().pop() : '2000-01-01T00:00:00Z';
  const [acct, positions, trades, logs, emails, sources, costs, rulechanges] = await Promise.all([
    A.account(), A.positions(), db.list('trades'), db.list('log'), db.list('emails'), db.list('sources'), db.list('costs'), db.list('rulechanges')
  ]);
  const since = x => x && x > lastTs;
  const opened = trades.filter(t => since(t.created_ts));
  const closed = trades.filter(t => t.status === 'closed' && since(t.exit_ts));
  const done = trades.filter(t => t.status === 'closed' && t.pnl != null);
  const totalPnl = done.reduce((s, t) => s + t.pnl, 0);
  const wins = done.filter(t => t.pnl > 0).length;
  const eq = +acct.equity, dayChg = eq - +acct.last_equity;
  const quiet = logs.filter(l => since(l.ts) && l.quiet_reason).map(l => l.quiet_reason);
  const errs = logs.filter(l => since(l.ts) && l.error).length;
  const mails = emails.filter(e => since(e.replied_ts) || (e.status === 'processed' && since(e.received)));
  const cost = costs.filter(c => c.day >= new Date(Date.now() - 864e5).toISOString().slice(0, 10)).reduce((s, c) => s + c.usd, 0);
  const totalCost = costs.reduce((s, c) => s + c.usd, 0);

  const L = [];
  const H = [];
  const nOpen = opened.length, nClose = closed.length;
  const head = `${final ? 'FINAL pilot summary' : 'Evening report'} - ${U.etDate()}`;
  L.push(head);
  L.push(`Portfolio ${U.usd(eq)} (${U.pct((eq / 100000 - 1) * 100)} since start). Change since last close ${U.usd(dayChg)}. Cash ${U.usd(+acct.cash)}.`);
  H.push(`<h2 style="margin:0 0 4px">${U.esc(head)}</h2><p style="margin:0 0 12px;color:#444">Portfolio <b>${U.usd(eq)}</b> (${U.pct((eq / 100000 - 1) * 100)} since start) &middot; change since last close ${U.usd(dayChg)} &middot; cash ${U.usd(+acct.cash)}</p>`);

  const sec = (title, lines, html) => { L.push('\n' + title); L.push(...lines); H.push(`<h3 style="margin:16px 0 6px">${U.esc(title)}</h3>${html}`); };

  if (!nOpen && !nClose) {
    const why = quiet.length ? [...new Set(quiet)].slice(-3).join(' ') : 'No qualifying news event was found.';
    sec('Nothing was bought or sold', [`Reason: ${why}`], `<p>No trades were made since the last report.<br><b>Why:</b> ${U.esc(why)}</p>`);
  }
  if (nOpen) sec(`Bought (${nOpen})`, opened.map(t => `- ${t.symbol} x${t.qty} @ ${t.entry_price} (${t.position_pct}% of portfolio). Why: ${t.reason}\n  News: ${t.headline} [${t.source}] ${t.news_url}`),
    '<ul>' + opened.map(t => `<li><b>${U.esc(t.symbol)}</b> &times;${t.qty} @ ${t.entry_price} (${t.position_pct}% of portfolio)<br>${U.esc(t.reason)}<br><small>News: <a href="${U.esc(t.news_url)}">${U.esc(t.headline)}</a> (${U.esc(t.source)}, confidence ${t.confidence}, source trust ${t.source_trust})</small></li>`).join('') + '</ul>');
  if (nClose) sec(`Sold (${nClose})`, closed.map(t => `- ${t.symbol} x${t.qty}: ${t.entry_price} -> ${t.exit_price} = ${U.usd(t.pnl)} (${U.pct(t.pnl_pct)}), exit: ${t.exit_reason}. ${t.lesson || ''}`),
    '<ul>' + closed.map(t => `<li><b>${U.esc(t.symbol)}</b> ${t.entry_price} &rarr; ${t.exit_price}: <b style="color:${t.pnl >= 0 ? '#117a3d' : '#b3261e'}">${U.usd(t.pnl)} (${U.pct(t.pnl_pct)})</b>, exit: ${U.esc(t.exit_reason)}<br><small>${U.esc(t.lesson || '')}</small></li>`).join('') + '</ul>');

  const open = trades.filter(t => t.status === 'open' || t.status === 'pending');
  sec(`Earlier trades still open (${open.length})`, open.length ? open.map(t => {
    const p = positions.find(x => x.symbol === t.symbol);
    return `- ${t.symbol} x${t.qty} entered ${t.entry_date} @ ${t.entry_price}${p ? `, now ${(+p.current_price).toFixed(2)} (${U.pct(+p.unrealized_plpc * 100)})` : ''}`;
  }) : ['- none'], open.length ? '<ul>' + open.map(t => {
    const p = positions.find(x => x.symbol === t.symbol);
    return `<li><b>${U.esc(t.symbol)}</b> &times;${t.qty}, entered ${t.entry_date} @ ${t.entry_price}${p ? `, now ${(+p.current_price).toFixed(2)} (${U.pct(+p.unrealized_plpc * 100)})` : ''}</li>`;
  }).join('') + '</ul>' : '<p>None.</p>');

  const wr = done.length ? Math.round(wins / done.length * 100) : 0;
  sec('Pilot to date', [`Completed trades: ${done.length} (committee wants 20). Win rate ${wr}%. Realised P&L ${U.usd(totalPnl)}.`],
    `<p>Completed trades: <b>${done.length}</b> (committee wants 20). Win rate ${wr}%. Realised P&L ${U.usd(totalPnl)}.</p>`);

  const srcRows = sources.sort((a, b) => b.w - a.w);
  if (srcRows.length) sec('Source trust (learned from closed trades)', srcRows.map(s => `- ${s.key}: trust ${s.w} (${s.wins}/${s.n} wins)`),
    '<ul>' + srcRows.map(s => `<li>${U.esc(s.key)}: trust <b>${s.w}</b> (${s.wins}/${s.n} wins)</li>`).join('') + '</ul>');

  if (mails.length) sec('Emails handled', mails.map(e => `- ${e.from}: "${e.subject}" -> ${(e.applied || []).join('; ') || 'no rule change'}`),
    '<ul>' + mails.map(e => `<li>${U.esc(e.from)}: &ldquo;${U.esc(e.subject)}&rdquo; &rarr; ${U.esc((e.applied || []).join('; ') || 'no rule change')}</li>`).join('') + '</ul>');

  const rc = rulechanges.filter(c => since(c.ts)).sort((a, b) => a.ts.localeCompare(b.ts));
  if (rc.length) sec('Rule changes from your emails (followed from then on)',
    rc.map(c => `- ${c.ts.slice(0, 16).replace('T', ' ')} UTC, "${c.subject}": ${c.applied.join('; ')}`),
    '<ul>' + rc.map(c => `<li>${U.esc(c.ts.slice(0, 16).replace('T', ' '))} UTC &middot; &ldquo;${U.esc(c.subject)}&rdquo;<br>${U.esc(c.applied.join('; '))}</li>`).join('') + '</ul>');

  const rl = `Max ${rules.max_position_pct}% per stock, sell within ${rules.hold_days} trading day(s), take-profit ${rules.take_profit_pct}%, stop ${rules.stop_loss_pct}%, cash reserve ${rules.cash_reserve_pct}%${rules.paused ? ', BUYING PAUSED' : ''}${rules.blocked_symbols.length ? ', blocked: ' + rules.blocked_symbols.join(',') : ''}${rules.extra_instructions.length ? '. Standing instructions: ' + rules.extra_instructions.join(' | ') : ''}.`;
  sec('Rules in force', [rl], `<p>${U.esc(rl)}</p>`);
  const cl = `AI cost last 24h: $${cost.toFixed(4)} (total $${totalCost.toFixed(4)}). Hosting and data: free tiers.${errs ? ` Scan errors this period: ${errs}.` : ''}`;
  sec('Cost of running the system', [cl], `<p>${U.esc(cl)}</p>`);
  L.push('\nPaper trading only. Learning exercise, not investment advice.');
  H.push('<p style="color:#888;font-size:12px">Paper trading only. Learning exercise, not investment advice. Sent automatically by the Anchorline pilot system.</p>');

  const subject = `Anchorline pilot ${final ? 'FINAL summary' : 'evening report'} ${U.etDate()}: ` +
    (nOpen || nClose ? `${nOpen} bought, ${nClose} sold` : 'no trades today') + `, portfolio ${U.usd(eq)}`;
  return { subject, text: L.join('\n'), html: `<div style="font-family:Arial,sans-serif;max-width:680px;font-size:14px;line-height:1.45">${H.join('')}</div>` };
}

async function sendReport(opts = {}) {
  const r = await buildReport(opts);
  const to = process.env.REPORT_TO || 'squad_1@pg27.mesaschool.co';
  const id = await mail.send({ to, subject: r.subject, html: r.html, text: r.text });
  const ts = new Date().toISOString();
  await db.put('reports', ts, { ts, subject: r.subject, to, message_id: id, final: !!opts.final });
  return { to, subject: r.subject };
}
module.exports = { sendReport, buildReport };
