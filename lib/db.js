// Tiny document store on Supabase (table al_docs) via secret-checked RPC functions.
const U = () => process.env.SUPABASE_URL, K = () => process.env.SUPABASE_ANON_KEY, S = () => process.env.DB_SECRET;

async function rpc(fn, args) {
  const r = await fetch(`${U()}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: K(), Authorization: `Bearer ${K()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ s: S(), ...args })
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`db ${fn} ${r.status}: ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}

exports.put = (c, i, d) => rpc('al_put', { c, i: String(i), d });
exports.get = async (c, i) => (await rpc('al_get', { c, i: String(i) })) || null;
exports.list = async c => ((await rpc('al_list', { c })) || []).map(x => ({ ...x.data, _id: x.id, _at: x.updated_at }));
