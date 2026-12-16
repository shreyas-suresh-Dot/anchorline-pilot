// Read-only data for the dashboard. Views: karthik (full), family (one family's share), anand (overall summary).
const A = require('../lib/alpaca');
const db = require('../lib/db');
const R = require('../lib/rules');
const families = require('../lib/families');

const STARTING = 100000;

module.exports = async (req, res) => {
  const view = (req.query && req.query.view) || 'anand';
  const famId = Number((req.query && req.query.family) || 1);
  try {
    const [acct, positions, hist, trades, sources, costs, rules, clock, logs, eqSnaps] = await Promise.all([
      A.account(), A.positions(), A.history('1W', '15Min').catch(() => null),
      db.list('trades'), db.list('sources'), db.list('costs'), R.getRules(), A.clock().catch(() => null), db.list('log'), db.list('equity')
    ]);
    logs.sort((a, b) => b.ts.localeCompare(a.ts));
    const equity = +acct.equity;
    const closed = trades.filter(t => t.status === 'closed' && t.pnl != null);
    const open = trades.filter(t => t.status === 'open' || t.status === 'pending').map(t => {
      const p = positions.find(x => x.symbol === t.symbol);
      return { ...t, current_price: p ? +p.current_price : null, unrealized: p ? +p.unrealized_pl : null, unrealized_pct: p ? +p.unrealized_plpc * 100 : null };
    });
    const wins = closed.filter(t => t.pnl > 0).length;
    const realised = closed.reduce((s, t) => s + t.pnl, 0);
    let chart = hist && hist.timestamp ? hist.timestamp.map((t, i) => ({ t: t * 1000, v: hist.equity[i] })).filter(p => p.v != null && p.v > 0) : [];
    // Fall back to the system's own snapshots (one per scan) when the broker's history is still empty.
    if (chart.length < 2) {
      chart = eqSnaps.filter(s => s.equity > 0).map(s => ({ t: Date.parse(s.ts), v: s.equity })).sort((a, b) => a.t - b.t);
      if (chart.length) chart.push({ t: Date.now(), v: +acct.equity });
      if (chart.length === 1) chart.unshift({ t: chart[0].t - 60e3, v: STARTING });
    }
    const base = {
      view, as_of: new Date().toISOString(),
      account: { equity, cash: +acct.cash, starting: STARTING, return_pct: (equity / STARTING - 1) * 100, pnl: equity - STARTING, day_change: equity - +acct.last_equity, status: acct.status },
      stats: { completed: closed.length, open: open.length, wins, losses: closed.length - wins, win_rate: closed.length ? wins / closed.length * 100 : null, realised, target: 20 },
      chart,
      market: clock ? { is_open: clock.is_open, next_open: clock.next_open, next_close: clock.next_close } : null,
      last_check: logs.length ? logs[0].ts : null, paused: !!rules.paused,
      exposure: {
        positions: positions.map(p => ({ symbol: p.symbol, pct: +p.market_value / equity * 100 })).sort((a, b) => b.pct - a.pct),
        cash_pct: +acct.cash / equity * 100, cap_pct: rules.max_position_pct, hard_cap_pct: R.HARD.max_position_pct, reserve_pct: rules.cash_reserve_pct
      }
    };
    const slim = t => ({ id: t._id, symbol: t.symbol, qty: t.qty, status: t.status, entry_ts: t.entry_ts, entry_price: t.entry_price, exit_ts: t.exit_ts, exit_price: t.exit_price, pnl: t.pnl, pnl_pct: t.pnl_pct, exit_reason: t.exit_reason });
    if (view === 'anand') {
      const best = [...closed].sort((a, b) => b.pnl - a.pnl)[0], worst = [...closed].sort((a, b) => a.pnl - b.pnl)[0];
      return send(res, { ...base, best: best && slim(best), worst: worst && slim(worst), open: open.map(t => ({ symbol: t.symbol, unrealized_pct: t.unrealized_pct })) });
    }
    if (view === 'family') {
      const fam = families.find(f => f.id === famId) || families[0];
      const k = fam.share_pct / 100;
      return send(res, {
        ...base, families: families.map(f => ({ id: f.id, name: f.name })),
        family: { ...fam, value: equity * k, invested: STARTING * k, pnl: (equity - STARTING) * k, realised: realised * k },
        trades: [...closed].sort((a, b) => (b.exit_ts || '').localeCompare(a.exit_ts || '')).slice(0, 60).map(t => ({ ...slim(t), reason: t.reason, headline: t.headline, family_pnl: t.pnl * k })),
        open: open.map(t => ({ symbol: t.symbol, qty: t.qty, entry_price: t.entry_price, family_value: (t.current_price || t.entry_price) * t.qty * k, unrealized_pct: t.unrealized_pct }))
      });
    }
    const eq = eqSnaps;
    const [emails, reports, rulechanges] = await Promise.all([db.list('emails'), db.list('reports'), db.list('rulechanges')]);
    const infra = 0;
    return send(res, {
      ...base, rules,
      open, trades: [...trades].sort((a, b) => (b.created_ts || '').localeCompare(a.created_ts || '')),
      sources: sources.sort((a, b) => b.w - a.w),
      costs: costs.sort((a, b) => a.day.localeCompare(b.day)).map(c => ({ ...c, infra_usd: infra, total_usd: c.usd + infra })),
      logs: logs.slice(0, 40).map(l => ({ ts: l.ts, kind: l.kind, notes: l.notes, quiet_reason: l.quiet_reason, actions: l.actions, equity: l.equity, error: l.error, news_considered: l.news_considered })),
      emails: emails.sort((a, b) => (b.received || '').localeCompare(a.received || '')).slice(0, 30).map(e => ({ from: e.from, subject: e.subject, received: e.received, status: e.status, intent: e.intent, applied: e.applied, rejected: e.rejected, reply: e.reply })),
      reports: reports.sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 10),
      rulechanges: rulechanges.sort((a, b) => b.ts.localeCompare(a.ts)),
      equity_points: eq.length
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
};
function send(res, o) { res.setHeader('Cache-Control', 's-maxage=20, stale-while-revalidate=60'); res.status(200).json(o); }
