// Contact endpoint for the visibility-review form.
//
// Runs server-side so the two secrets stay off the client: RECAPTCHA_SECRET
// (Google's siteverify sends no CORS headers, so this call is impossible from a
// browser) and RESEND_API_KEY (Resend rejects browser-origin requests).
//
// Required Vercel environment variables:
//   RECAPTCHA_SECRET  — secret key from the reCAPTCHA admin console
//   RESEND_API_KEY    — API key from resend.com
//   MAIL_FROM         — verified sender, e.g. "JMC site <noreply@jordanmarketingconsultants.com>"
//                       (use "onboarding@resend.dev" before the domain is verified)
//   MAIL_TO           — defaults to info@jordanmarketingconsultants.com

// Accepts a comma-separated list, so mail can go to the client's address and a
// backup inbox at the same time. That matters while info@ has no mailbox: a
// verified domain means Resend now ACCEPTS a send to info@ and bounces it
// silently afterwards, so a second recipient is the only thing standing between
// a submitted form and a lost lead.
const MAIL_TO = (process.env.MAIL_TO || 'info@jordanmarketingconsultants.com')
  .split(',')
  .map(function (address) { return address.trim(); })
  .filter(Boolean);

// The site currently uses the v2 checkbox, whose siteverify reply carries no
// score — for v2 a `success: true` is the whole verdict. This threshold only
// comes into play if the page is ever switched back to v3, which does return
// 0.0–1.0; 0.5 is Google's suggested starting point.
const SCORE_THRESHOLD = 0.5;

const FIELDS = [
  ['name', 'Name', true],
  ['business_name', 'Business Name', true],
  ['email', 'Email', true],
  ['phone', 'Phone', false],
  ['website', 'Website', true],
  ['service_area', 'City / Service Area', true],
  ['target_keywords', 'What they want to be found for', true]
];

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

async function readBody(req) {
  // Vercel parses JSON and urlencoded bodies for us, but a direct form POST
  // (no JS) arrives as a stream if the parser is skipped — handle both.
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); }
    catch { return Object.fromEntries(new URLSearchParams(req.body)); }
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); }
  catch { return Object.fromEntries(new URLSearchParams(raw)); }
}

// CommonJS on purpose: there is no package.json in this project, so Vercel's
// Node runtime treats .js as CJS and `export default` would fail at import.
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  let data;
  try {
    data = await readBody(req);
  } catch {
    return res.status(400).json({ error: 'Could not read the submitted form.' });
  }

  // Honeypot: a real visitor never sees this field, so anything in it is a bot.
  // Answer 200 so the bot cannot tell it was filtered.
  if (data.website_hp) {
    return res.status(200).json({ ok: true });
  }

  const missing = FIELDS.filter(([key, , required]) => required && !String(data[key] || '').trim())
    .map(([, label]) => label);
  if (missing.length) {
    return res.status(400).json({ error: 'Please fill in: ' + missing.join(', ') + '.' });
  }

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(data.email).trim())) {
    return res.status(400).json({ error: 'That email address does not look right.' });
  }

  // --- reCAPTCHA -------------------------------------------------------------
  // Skipped rather than failed when unconfigured: a missing env var should not
  // silently swallow real enquiries. The log line is the signal to go fix it.
  if (process.env.RECAPTCHA_SECRET) {
    try {
      const verify = await fetch('https://www.google.com/recaptcha/api/siteverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          secret: process.env.RECAPTCHA_SECRET,
          response: String(data['g-recaptcha-response'] || ''),
          remoteip: (req.headers['x-forwarded-for'] || '').split(',')[0].trim()
        })
      });
      const result = await verify.json();

      if (!result.success || (typeof result.score === 'number' && result.score < SCORE_THRESHOLD)) {
        console.warn('reCAPTCHA rejected', {
          score: result.score,
          errors: result['error-codes']
        });
        return res.status(400).json({
          error: 'We could not verify this submission. Please email info@jordanmarketingconsultants.com directly.'
        });
      }
    } catch (err) {
      // Google being unreachable must not cost you a lead — log and continue.
      console.error('reCAPTCHA verification failed to run:', err);
    }
  } else {
    console.warn('RECAPTCHA_SECRET is not set — submissions are unverified.');
  }

  // --- Send -----------------------------------------------------------------
  if (!process.env.RESEND_API_KEY) {
    console.error('RESEND_API_KEY is not set — cannot send mail.');
    return res.status(500).json({
      error: 'The form is not fully configured yet. Please email info@jordanmarketingconsultants.com.'
    });
  }

  const rows = FIELDS.map(([key, label]) => {
    const value = String(data[key] || '').trim() || '—';
    return `<tr>
      <td style="padding:6px 14px 6px 0;vertical-align:top;color:#5a6b7c;white-space:nowrap;">${escapeHtml(label)}</td>
      <td style="padding:6px 0;vertical-align:top;color:#12212f;"><strong>${escapeHtml(value)}</strong></td>
    </tr>`;
  }).join('');

  const text = FIELDS
    .map(([key, label]) => `${label}: ${String(data[key] || '').trim() || '—'}`)
    .join('\n');

  try {
    const send = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: process.env.MAIL_FROM || 'JMC site <onboarding@resend.dev>',
        to: MAIL_TO,
        // So you can hit Reply and answer the prospect directly.
        reply_to: String(data.email).trim(),
        subject: `Visibility Review Request: ${String(data.business_name || data.name).trim()}`,
        text,
        html: `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;">
          <h2 style="margin:0 0 16px;color:#12212f;">New visibility review request</h2>
          <table style="border-collapse:collapse;">${rows}</table>
        </div>`
      })
    });

    if (!send.ok) {
      const detail = await send.text();
      console.error('Resend rejected the message:', send.status, detail);
      return res.status(502).json({
        error: 'We could not send your request. Please email info@jordanmarketingconsultants.com directly.'
      });
    }
  } catch (err) {
    console.error('Resend request failed:', err);
    return res.status(502).json({
      error: 'We could not send your request. Please email info@jordanmarketingconsultants.com directly.'
    });
  }

  return res.status(200).json({ ok: true });
};
