// Pilot rules. HARD limits come from the committee and can never be overridden, not even by email.
const db = require('./db');

const DEFAULTS = {
  max_position_pct: 8,      // % of portfolio per stock (committee cap is 10)
  hold_days: 1,             // sell after this many trading days (committee cap is 3)
  take_profit_pct: 2.5,
  stop_loss_pct: 4,          // wide enough that normal intraday noise does not trigger it
  min_confidence: 0.6,     // confidence x source trust must reach this
  cash_reserve_pct: 10,     // cash never goes below this % of equity
  max_new_per_scan: 3,
  max_open: 10,
  paused: false,
  flatten_requested: false,
  blocked_symbols: [],
  blocked_sources: [],
  extra_instructions: [],
  pilot_start: '2026-12-14',
  pilot_end: '2026-12-18'
};
const HARD = { max_position_pct: 10, sizing_ceiling_pct: 9.5, hold_days: 3, min_cash_reserve: 5 };

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

async function getRules() {
  const r = (await db.get('config', 'rules')) || {};
  const o = { ...DEFAULTS, ...r };
  o.max_position_pct = clamp(Number(o.max_position_pct) || 8, 0.5, HARD.max_position_pct);
  o.hold_days = clamp(Math.round(Number(o.hold_days) || 1), 1, HARD.hold_days);
  o.cash_reserve_pct = clamp(Number(o.cash_reserve_pct) || 10, HARD.min_cash_reserve, 50);
  return o;
}
const saveRules = r => db.put('config', 'rules', r);

// Applies a structured change request; returns what was applied / rejected.
function applyChanges(rules, ch) {
  const r = {
    ...rules,
    blocked_symbols: [...(rules.blocked_symbols || [])],
    blocked_sources: [...(rules.blocked_sources || [])],
    extra_instructions: [...(rules.extra_instructions || [])]
  };
  const applied = [], rejected = [];
  ch = ch || {};
  const num = (k, min, max, label, unit, int) => {
    if (ch[k] == null || ch[k] === '') return;
    let v = Number(ch[k]);
    if (!isFinite(v)) { rejected.push(`${label}: "${ch[k]}" is not a number`); return; }
    if (int) v = Math.round(v);
    const c = clamp(v, min, max);
    r[k] = c;
    applied.push(c !== v
      ? `${label} set to ${c}${unit} (asked for ${v}${unit}; the committee limit is ${min}-${max}${unit})`
      : `${label} set to ${c}${unit}`);
  };
  num('max_position_pct', 0.5, HARD.max_position_pct, 'Max position size', '%');
  num('hold_days', 1, HARD.hold_days, 'Max holding period', ' trading day(s)', true);
  num('take_profit_pct', 0.5, 20, 'Take-profit', '%');
  num('stop_loss_pct', 0.5, 10, 'Stop-loss', '%');
  num('min_confidence', 0.3, 0.95, 'Minimum confidence', '');
  num('cash_reserve_pct', HARD.min_cash_reserve, 50, 'Cash reserve', '%');
  num('max_new_per_scan', 0, 5, 'Max new trades per scan', '', true);
  num('max_open', 1, 10, 'Max open positions', '', true);
  if (ch.paused != null) { r.paused = !!ch.paused; applied.push(r.paused ? 'New buying PAUSED' : 'New buying RESUMED'); }
  if (ch.flatten) { r.flatten_requested = true; applied.push('All open positions will be sold at the next check'); }
  const syms = a => (Array.isArray(a) ? a : []).map(x => String(x).toUpperCase().trim()).filter(x => /^[A-Z.]{1,6}$/.test(x));
  const srcs = a => (Array.isArray(a) ? a : []).map(x => String(x).toLowerCase().trim()).filter(Boolean);
  for (const s of syms(ch.add_blocked_symbols)) if (!r.blocked_symbols.includes(s)) { r.blocked_symbols.push(s); applied.push(`${s} blocked from new buys`); }
  for (const s of syms(ch.remove_blocked_symbols)) if (r.blocked_symbols.includes(s)) { r.blocked_symbols = r.blocked_symbols.filter(x => x !== s); applied.push(`${s} unblocked`); }
  for (const s of srcs(ch.add_blocked_sources)) if (!r.blocked_sources.includes(s)) { r.blocked_sources.push(s); applied.push(`News source "${s}" ignored from now on`); }
  for (const s of srcs(ch.remove_blocked_sources)) if (r.blocked_sources.includes(s)) { r.blocked_sources = r.blocked_sources.filter(x => x !== s); applied.push(`News source "${s}" allowed again`); }
  if (ch.clear_extra_instructions) { r.extra_instructions = []; applied.push('Earlier standing instructions cleared'); }
  if (ch.extra_instruction && String(ch.extra_instruction).trim()) {
    const t = String(ch.extra_instruction).trim().slice(0, 300);
    r.extra_instructions.push(t);
    applied.push(`Standing instruction added: "${t}"`);
  }
  return { rules: r, applied, rejected };
}

module.exports = { DEFAULTS, HARD, getRules, saveRules, applyChanges };
