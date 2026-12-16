// Gemini wrapper with per-day cost tracking (estimate from public per-million-token list prices).
const db = require('./db');
const MODEL = () => process.env.GEMINI_MODEL || 'gemini-3.5-flash';
const BACKUP = 'gemini-3.1-flash-lite';
const LAST = 'gemini-flash-latest';
const PRICE = m => (/lite/.test(m) ? { i: 0.10, o: 0.40 } : /pro/.test(m) ? { i: 1.25, o: 10 } : { i: 0.30, o: 2.50 });

async function addCost(usage, model) {
  const day = new Date().toISOString().slice(0, 10);
  const p = PRICE(model);
  const inT = usage.promptTokenCount || 0;
  const outT = (usage.candidatesTokenCount || 0) + (usage.thoughtsTokenCount || 0);
  const cur = (await db.get('costs', day)) || { day, calls: 0, in_tokens: 0, out_tokens: 0, usd: 0, model };
  cur.calls += 1; cur.in_tokens += inT; cur.out_tokens += outT;
  cur.usd = +(cur.usd + (inT * p.i + outT * p.o) / 1e6).toFixed(6);
  cur.model = model;
  await db.put('costs', day, cur);
}

async function call(model, prompt, ms) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const r = await fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(ms),
    headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
    })
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`${model} ${r.status}: ${JSON.stringify(j).slice(0, 160)}`);
  if (j.usageMetadata) await addCost(j.usageMetadata, model).catch(() => {});
  const txt = ((j.candidates || [])[0]?.content?.parts || []).map(p => p.text || '').join('');
  const out = JSON.parse(txt.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim());
  Object.defineProperty(out, '_model', { value: model, enumerable: false });
  return out;
}

const within = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('primary slow')), ms))]);

// The main model is often overloaded, so a fast backup model runs in parallel.
// The main model's answer is used if it arrives within 40s; otherwise the backup's.
async function gen(prompt) {
  const errs = [];
  const primary = call(MODEL(), prompt, 50000); primary.catch(() => {});
  const backup = MODEL() === BACKUP ? null : call(BACKUP, prompt, 45000);
  if (backup) backup.catch(() => {});
  try { return await within(primary, 40000); } catch (e) { errs.push(e.message); }
  if (backup) { try { return await backup; } catch (e) { errs.push(e.message); } }
  try { return await call(LAST, prompt, 25000); } catch (e) { errs.push(e.message); }
  throw new Error('All AI models failed: ' + errs.join(' | '));
}
module.exports = { gen };
