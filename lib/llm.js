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

// Fallback chain: if a model is overloaded (503/429) or fails, the next one is tried.
const CHAIN = () => [...new Set([MODEL(), 'gemini-3.5-flash', 'gemini-flash-latest', 'gemini-3.1-flash-lite'])];

async function gen(prompt) {
  let lastErr;
  const t0 = Date.now();
  for (const model of CHAIN()) {
    if (Date.now() - t0 > 75000) break; // keep inside the function time limit
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    try {
      const r = await fetch(url, {
        method: 'POST',
        signal: AbortSignal.timeout(45000),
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
    } catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 800)); }
  }
  throw lastErr;
}
module.exports = { gen };
