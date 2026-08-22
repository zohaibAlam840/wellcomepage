# JMC coming-soon page — deploy notes

Static page plus one serverless function. `index.html`, `vercel.json`, and
`api/contact.js` are the whole deployment.

## Current state: staging (noindexed)

Two locks are on, deliberately:

1. `index.html` → `<meta name="robots" content="noindex, nofollow">`
2. `vercel.json` → sends `X-Robots-Tag: noindex, nofollow` on every response

Vercel also noindexes preview deployments by default, but these two make it explicit
regardless of which URL the build lands on.

**Also turn on Deployment Protection** for the staging build — Vercel dashboard →
Project → Settings → Deployment Protection → *Standard Protection* (or *Password
Protection*). That is a dashboard toggle; it cannot be set from a file in the repo.

## Routing (item 11)

`vercel.json` rewrites `/(.*)` → `/index.html`, so:

- the root domain returns **200** with the page
- every old URL from the current site (`/local-seo-service/`, `/real-estate-seo`, …)
  also returns **200** with this page instead of a 404

Note this is a *rewrite*, not a redirect — the old URL stays in the address bar and no
301 is issued. That is the right behaviour for a holding page. When the real site ships,
replace the catch-all with proper 301s to the matching new pages (the redirect map in
`JMC_BUILD_SPEC.md` §2 covers the legacy URLs) so link equity transfers.

## Launch checklist — September 2026

- [ ] `index.html`: change the robots meta to `index, follow` (marked with a comment in the file)
- [ ] `vercel.json`: delete the whole `headers` block
- [ ] Turn Deployment Protection back off for production
- [ ] Set the four env vars below in Vercel (see *The form*)
- [ ] Verify `jordanmarketingconsultants.com` as a sending domain in Resend, then switch
      `MAIL_FROM` off `onboarding@resend.dev`
- [ ] Confirm `info@jordanmarketingconsultants.com` is receiving mail
- [ ] Swap the catch-all rewrite for the real 301 map
- [ ] Submit the new sitemap in Search Console

## The form

`<form id="reviewForm">` POSTs to `/api/contact`, a Vercel function that:

1. drops anything with the honeypot field filled (answers 200 so bots learn nothing)
2. validates the required fields server-side
3. verifies the reCAPTCHA v2 checkbox token against `RECAPTCHA_SECRET`
4. sends the enquiry through Resend, with `reply_to` set to the prospect's address

### Environment variables (Vercel dashboard → Settings → Environment Variables)

| Name | Notes |
| --- | --- |
| `RECAPTCHA_SECRET` | Secret key from the reCAPTCHA admin console. **Never commit this.** |
| `RESEND_API_KEY` | From resend.com. **Never commit this.** |
| `MAIL_FROM` | Verified sender. Use `JMC site <onboarding@resend.dev>` until the domain is verified. |
| `MAIL_TO` | Optional; defaults to `info@jordanmarketingconsultants.com`. |

The page uses the **v2 "I'm not a robot" checkbox**. Its **site** key is public and
lives in `index.html` on the `data-sitekey` attribute of `<div class="g-recaptcha">`.
The **secret** key must never appear there — Google's `siteverify` sends no CORS
headers, so it is unusable from a browser anyway.

Note the key type must match the widget: a v3 (score-based) key in the v2 checkbox
renders "ERROR for site owner: Invalid site key". Register keys as
*Challenge (v2) → "I'm not a robot" Checkbox*.

### Failure behaviour

Deliberately biased toward not losing a lead: if `RECAPTCHA_SECRET` is unset, or Google
is unreachable, the submission is logged and still sent. Only a *confirmed* failed
verification is rejected. A missing `RESEND_API_KEY` returns a 500 telling the visitor
to email directly.

v2 tokens are single-use, so the client resets the widget after any failed submit —
otherwise a retry reuses a spent token and fails verification.

### Watch out

`vercel.json` rewrites `/(.*)` → `/index.html`. Vercel resolves functions before
rewrites, so `/api/contact` should win — **confirm this on the first deploy** rather than
assuming it. If the rewrite swallows the route, add an explicit exclusion for `/api/*`.
