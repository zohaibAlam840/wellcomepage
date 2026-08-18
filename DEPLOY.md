# JMC coming-soon page — deploy notes

Static, single file. `index.html` + `vercel.json` are the whole deployment.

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
- [ ] Wire the form: set `action="…"` on `<form id="reviewForm">` to the real endpoint, then
      delete the interim `<script>` block at the bottom of `index.html`
- [ ] Confirm `info@jordanmarketingconsultants.com` is receiving mail
- [ ] Swap the catch-all rewrite for the real 301 map
- [ ] Submit the new sitemap in Search Console

## The form

There is no backend yet. Until `action=` is set, the submit button validates the fields
and hands the message to the visitor's mail app addressed to
`info@jordanmarketingconsultants.com`. That works, but it depends on the visitor having a
mail client configured — wire a real endpoint before any traffic is sent here.
