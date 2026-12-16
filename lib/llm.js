// Gemini wrapper with per-day cost tracking (estimate from public per-million-token list prices).
const db = require('./db');
const MODEL = () => process.env.GEMINI_MODEL || 'gemini-flash-latest';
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

async function gen(prompt) {
  const model = MODEL();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  let lastErr;
  const t0 = Date.now();
  for (let a = 0; a < 2; a++) {
    if (a && Date.now() - t0 > 50000) break; // no time left for a retry
    try {
      const r = await fetch(url, {
        method: 'POST',
        signal: AbortSignal.timeout(55000),
        headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
        })
      });
      const j = await r.json();
      if (!r.ok) throw new Error(`gemini ${r.status}: ${JSON.stringify(j).slice(0, 200)}`);
      if (j.usageMetadata) await addCost(j.usageMetadata, model).catch(() => {});
      const txt = ((j.candidates || [])[0]?.content?.parts || []).map(p => p.text || '').join('');
      const clean = txt.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
      return JSON.parse(clean);
    } catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 1500 * (a + 1))); }
  }
  throw lastErr;
}
module.exports = { gen };
