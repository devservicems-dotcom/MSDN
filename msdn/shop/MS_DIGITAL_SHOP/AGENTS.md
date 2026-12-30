<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

# MS Digital Network (project rules)

- The repo root is MS Digital Shop (TanStack Start, served under `/shop/`: Vite `base` and router `basepath` stay `/shop`); the other apps are plain Cloudflare Workers in `workers/` (member, founder, founder-mcp, msdn-ai-manager). Why: each app deploys separately with its own `wrangler.toml`.
- Database and sign-in stay on the owner's Firebase project (Realtime Database + Auth); never move data to another backend or widen `database.rules.json`. Why: owner's explicit requirement; live data.
- Sensitive writes (store status, product save/delete, payments) go through server routes that verify the Firebase token and the owner, never through wider client rules.
- A payment is marked paid only after a server-side provider status check (KomiPay check-transaction-status, MoneyFusion paiementNotif); an initiation answer or a browser return never settles it.
- AI text calls in the shop go through `src/lib/ai-providers.server.ts` (one attempt per configured provider); AI fallback never applies to payments.
- Trainings are created as drafts; publishing, Telegram lesson sending, media generation and Drive export are separate manual founder actions. Automations (daily briefing, hourly drafts) are off by default and read `founderCenter/automation`.
- `public/msdn-modern-2027.css` is identical in member, founder and msdn-ai-manager; edit the three together. Do not remove or rename the older layered CSS files: worker test scripts assert on them.
- `workers/` and `docs/` are excluded from the shop's ESLint/oxlint/TypeScript; workers are checked with their own `scripts/test-*.mjs`.
- `bash scripts/build-delivery-zip.sh` rebuilds the delivery ZIP in the original folder layout (msdn/shop/MS_DIGITAL_SHOP, msdn/security/msdn-project).

- The first blue badge is free and granted by the server once per account (action `badge_claim`, marker `shop/badgeFirstFree/<uid>`); any later badge is the paid `verified_badge` purchase. Keep the eligibility rule in `canClaimFreeBadge`, which has its own tests.

- Every important MS CHOP screen has a stable query URL defined in src/lib/shop-view-url.ts; ShopApp's go() pushes history and listens to popstate, so Back, reload and shared links follow the visible screen. Keep historical ?produit=, ?boutique=, ?vue= values working.

- Growth Engine (`workers/founder/src/growth-admin.js`) opens with the founder's Firebase account: the page signs in with Firebase Auth and the server verifies the ID token through Founder Center code (owner only), then issues the HttpOnly session cookie. The separate `GROWTH_ADMIN_PASSWORD` is an optional fallback. Why: the owner could not sign in with a second, unknown password.
- The member help ("Aide intelligente" on the Support screen) calls the shop route `/shop/api/public/shop-ai` with mode `member`; AI Gateway calls stay in the shop app (`src/lib/lovable-ai.server.ts`), never in a worker. Its facts come from the live `llms.txt` and `/fn/public-pass-plans`, so prices are never hard-coded in the prompt.
- Member navigation icons come from `msdnIcon()` in `workers/member/public/utilisateur/app.js` (one stroke icon set); do not add emoji or glyph icons to the menu, header or bottom bar.
- Founder shortcuts (Applications MSDN, Growth Engine) are cloned into the sidebar bottom by the inline script in `fondateur/index.html`; nothing may float over page content.
- A shop block that fades in on scroll must stay visible without JavaScript or IntersectionObserver (`.reveal-block` keeps opacity 1). Why: hidden-until-scrolled blocks left the "Comment ça marche" page blank.

# Workers maintenance notes (from the former security/msdn-project/AGENTS.md)

- Keep public legal identity in public/legal-identity.js, mirrored in member and founder; this prevents inconsistent operator and registration information.
- Keep informational pages at the same paths on both applications and link them from public entry pages; this preserves navigation on either deployment.
- A public-content revision must not change providers, database, authentication or payment execution; deployments and real-payment verification are separate operations.
- https://msdigitalnetwork.site is the only official domain; member/src/seo.js owns the sitemap, robots, 301 redirects and the list of public pages. Regenerate member/public/sitemap.xml and robots.txt from it (scripts/test-seo-2027.mjs checks they match).
- A sitemap <lastmod> is the real date of the last significant content change of that page, edited by hand; never the build or current date.
- terms.html, privacy.html and legal.html stay noindex and out of the sitemap until their legal review is finished.
- Canonical redirects never touch /utilisateur, /fn/, /api/ or static files, so payments, webhooks and sign-in keep working on workers.dev.
- Public pages show support@msdigitalnetwork.site; pass prices on the home page come from /fn/public-pass-plans (same source as payment), never hard-coded text.
- The "Écosystème" block (every app links to the others) is generated identically in member, founder and msdn-ai-manager public pages; keep the three in sync with shop/src/components/shop/Ecosystem.tsx.
- public/msdn-2027.css and msdn-2027.js are an additive public layer (photos, reveal animations, FAQ, comparison table); do not fold them into the versioned ui-repair files.
- msdn-simple-2027c.css (member), founder-simple-2027c.css and msdn-manager-simple-2027c.css are presentation-only top layers, loaded last; fix visual issues there instead of adding another ui-repair file, because earlier layers use #app selectors with !important.
- The first Partner period and badge are granted automatically by member/server/partner-apply.js (partnerTrialUsed marks it used); any later period goes through paid renewal. A request previously rejected by staff stays in manual review so moderation is never bypassed.
- User-facing copy never says a status was verified or approved "par le Fondateur"; the owner asked for this wording to be removed.
- public/msdn-v2-system.css (member) is the shared design-token layer, loaded last on every member page; add shared tokens/components there instead of a new versioned repair file. Founder floating shortcuts are styled in fondateur/assets/css/msdn-v2-founder.css.
- "Mon profil" never offers to edit name, country, profession or bio once set (msdnProfileLocked mirrors users/$uid rules); corrections go through Support. Never loosen the Firebase rule to make the form work.
- The member shell renders the sponsored block only when window.MSDN_MEMBER_AD.html is set by a real ad source; no empty placeholder.
- Founder "Journal de surveillance" and "Journal des sauvegardes" are manual logs; rename them back only once a real automated check/backup exists.
- No ad script on privacy.html (no verified consent manager) nor on the payment follow page.

- `agent-studio/` holds the source of MS AGENT STUDIO V2, a separate app with its own deployment; it is excluded from the shop build, lint and typecheck. Why: the owner wants both projects kept in one repository.
- `workers/growth-app/` and `workers/delivery/` are deployed separately like the other workers.

- Status lifetime is read from `msdn/v3/publicSettings/statusRetention` (`statusHours`, `proHours`) through `_status-retention.js`, kept identical in member and founder `server/`; never hard-code 24 h again. Why: the owner sets the duration in Founder settings.
- Worker test scripts read shop files from the repo root and shared scripts from `workers/_shared-scripts/scripts`; run them from the worker folder after `bun install --production --ignore-scripts`.
- Founder "Gestion MS CHOP" links to `/shop/?vue=admin&embedded=founder&onglet=<tab>` as full pages; no iframe.

- The shop builds to `dist/` with a generated `dist/server/wrangler.json`; deploy it with `wrangler versions upload -c dist/server/wrangler.json --compatibility-flags nodejs_compat`, check the preview URL, then `wrangler versions deploy`. Why: the root `wrangler.toml` points at `.output/`, which this build does not produce.
- Worker `npm test` runs only in the delivery layout (`msdn/shop/MS_DIGITAL_SHOP`, `msdn/security/msdn-project`); stage a copy under /tmp before testing.

- A published MS BUILD site URL is built only by `siteUrl()` in `workers/web-builder/src/lib/projects.js`: `<slug>.<SITES_HOST_SUFFIX>` when that var is set on both `msdn-web-builder` and `msdn-sites`, otherwise the path URL. Why: subdomains need a wildcard DNS record and route first.
- Delete `.wrangler/deploy/` at the repo root after a shop build before deploying a worker: its redirect makes every `wrangler deploy` target the shop.
