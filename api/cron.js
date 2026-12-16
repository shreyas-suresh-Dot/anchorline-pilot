// Scheduled entry point. Called by Supabase pg_cron (see README). Secret-protected.
const engine = require('../lib/engine');
const inbox = require('../lib/inbox');
const report = require('../lib/report');
const db = require('../lib/db');

module.exports = async (req, res) => {
  const key = req.headers['x-cron-secret'] || (req.query && req.query.key);
  if (!process.env.CRON_SECRET || key !== process.env.CRON_SECRET) return res.status(401).json({ error: 'unauthorised' });
  const job = (req.query && req.query.job) || '';
  const force = req.query && req.query.force === '1';
  try {
    let out;
    if (job === 'scan') out = await engine.runScan({ mode: 'scan', force });
    else if (job === 'close') out = await engine.runScan({ mode: 'close', force });
    else if (job === 'inbox') out = await inbox.processInbox();
    else if (job === 'report') out = await report.sendReport();
    else if (job === 'final') out = await report.sendReport({ final: true });
    else if (job === 'dryscan') out = await engine.runScan({ dry: true });
    else if (job === 'preview') out = await report.buildReport();
    else return res.status(400).json({ error: 'unknown job' });
    res.status(200).json({ ok: true, job, out });
  } catch (e) {
    try { await db.put('log', new Date().toISOString(), { ts: new Date().toISOString(), kind: 'error', job, error: e.message, actions: [], notes: [e.message] }); } catch (x) { /* ignore */ }
    res.status(500).json({ ok: false, job, error: e.message });
  }
};
