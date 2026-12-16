const nodemailer = require('nodemailer');
const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const crypto = require('crypto');

const me = () => process.env.GMAIL_ADDRESS;
let tx;
const transport = () => tx || (tx = nodemailer.createTransport({
  host: 'smtp.gmail.com', port: 465, secure: true,
  auth: { user: me(), pass: process.env.GMAIL_APP_PASSWORD }
}));

async function send({ to, subject, html, text, inReplyTo }) {
  const info = await transport().sendMail({
    from: `"Anchorline Pilot (automated)" <${me()}>`, to, subject, html, text,
    ...(inReplyTo ? { inReplyTo, references: inReplyTo } : {})
  });
  return info.messageId;
}

// Only mail from the allow-listed pilot address(es). Read-only: flags are never changed.
const allowed = () => (process.env.ALLOWED_SENDERS || 'squad_1@pg27.mesaschool.co').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

async function pullUnseen(max = 20) {
  const c = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user: me(), pass: process.env.GMAIL_APP_PASSWORD }, logger: false });
  await c.connect();
  const out = [];
  const lock = await c.getMailboxLock('INBOX', { readOnly: true });
  try {
    const since = new Date(Date.now() - 3 * 864e5);
    let uids = [];
    for (const f of allowed()) uids.push(...((await c.search({ from: f, since }, { uid: true })) || []));
    uids = [...new Set(uids)].sort((a, b) => b - a);
    for (const uid of uids.slice(0, max)) {
      const m = await c.fetchOne(uid, { source: true }, { uid: true });
      const p = await simpleParser(m.source);
      const mid = p.messageId || `uid-${uid}-${p.date}`;
      out.push({
        uid, message_id: mid, id: crypto.createHash('sha1').update(mid).digest('hex').slice(0, 16),
        from: ((p.from && p.from.value && p.from.value[0] && p.from.value[0].address) || '').toLowerCase(),
        subject: p.subject || '(no subject)', text: (p.text || '').replace(/\r/g, '').slice(0, 4000),
        date: (p.date || new Date()).toISOString()
      });
    }
  } finally { lock.release(); }
  return { c, out };
}
async function markSeen(c) { try { await c.logout(); } catch (e) { /* ignore */ } }
module.exports = { send, pullUnseen, markSeen, me, allowed };
