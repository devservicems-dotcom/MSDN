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
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Linting

The `lint` script runs ESLint, then Oxlint with the strict rule set in
`tools/oxlint/strict.ts`, which `oxlint.config.ts` loads. Run it after
changing code and fix each finding in the code: do not disable a rule, add an
ignore, or add a cast to make it pass. The set is stricter than a usual React
setup: no `as` casts, `any` or `console`; named imports, not `import * as`;
return types on exports; braces on every `if`; explicit conditions
(`value !== null`, not `value`). Some rules read types, so fix type errors
first. `oxlint.config.ts` turns off the rules the starter files and
`src/components/ui/` break as shipped: add nothing to those lists. Oxlint
skips the files Lovable Cloud and Lovable Auth generate under
`src/integrations/`. Both tools skip the Lovable Emails files
(`src/routes/lovable/email/`, `src/routes/email/unsubscribe.ts`,
`src/lib/email-templates/`), companion apps (`expo/`, `mobile/`, `desktop/`),
`.lovable/` and agent tooling folders. The script reports ESLint errors only;
formatting is a warning, which `bunx eslint .` shows and `bunx eslint --fix .`
applies. Oxlint runs only after ESLint passes. When Lovable reports a `lint`
build error, that is this script failing after your last edit. The rules
belong to this project, so change one only when the user asks for a different
standard. Only Oxlint loads `tools/oxlint/`, `@cloudflare/oxlint-config`,
`@oxlint/plugins` and `oxlint-tsgolint`, so keep them even when a tool reports
them unused.
## Project rules

- Backend is the shared MSDN Firebase project (src/lib/firebase.ts, DB root msdn/v3/shop); keep data compatible with MSDN rules.
- The index route uses ssr: false because Firebase Auth, SSO token intake, and cart run only in the browser.
- Signed-out visitors see PresentationPage with no bottom mobile nav bar or sidebar; authenticated users see the full Shop workspace.
- Store, product and profile media upload only through the signed Cloudinary endpoint (/api/public/shop-cloud-sign); there is no Firebase Storage fallback, because the owner requires Cloudinary and a silent fallback hid a missing configuration.
- The Cloudinary account comes from src/lib/cloudinary-accounts.server.ts: CLOUDINARY_* Worker variables first, then the accounts saved in the Founder settings (msdn/v3/secrets/cloudinary, AES-GCM with SETTINGS_ENCRYPTION_KEY), the same order as the member and founder apps.
- Public SEO surface: /shop/catalogue is plain server-rendered HTML (src/lib/public-catalogue.server.ts) listing only published, approved products; search metadata and JSON-LD live in src/lib/shop-seo.ts and must mirror the visible FAQ.
- Every MSDN app lists the other apps with a redirect button; in the shop that list is src/components/shop/Ecosystem.tsx. Public links use https://msdigitalnetwork.site, never a workers.dev address.
- KomiPay B2C bank card uses server-side CVV encryption, in-memory card validation, embedded 3-D Secure iframe (redirect_portail_auth), and check-transaction-status polling by reference_transaction or reference_externe.
- Use redirect: "manual" (never redirect: "error") on server fetch calls so Cloudflare Workers never throw on runtime requests.
- Seller funds are escrowed: withdrawals count only orders released by src/lib/escrow-logic.ts (buyer confirmation, 7 days after shipping, 3 days for digital); never trust order status set by the client.
- Shipping (carrier + tracking), receipt confirmation and email-change alerts go through /api/public/shop-orders, which verifies the Firebase caller; the seller only sets status for digital orders.
- Shipping fees are a per-line flat `shippingFee` on physical products, recomputed server-side in serverCart/amountForPurpose.
- All app emails use shopLayout in src/lib/shop-mail.server.ts (same premium MSDN template, sent via the MSDN Gmail OAuth token); add new emails as builders there.
- Hosted payment links (MoneyFusion, KomiPay gateway) open in the HostedCheckout dialog instead of a blind redirect.
- PWA is manifest-only (public/manifest.webmanifest + InstallApp button); no service worker.
- tsconfig keeps noPropertyAccessFromIndexSignature false because the imported Firebase code reads raw records with dot access.
- MoneyFusion checkout always uses the short payin link built by moneyFusionPayinUrl (payin.moneyfusion.net/payment/<token>/<amount>/MS Digital Network (MSDN)); the user requires this exact format.
- Header shows one app logo (src/assets/shop-logo-256.png) on the left and the user's profile avatar on the right; logout lives in the menu/sidebar.
- MsdnAdsBanner falls back to house MSDN ads when no live campaign exists, so the ad slot is never empty.
- No MSDN ad banners on the presentation page or catalog (user removed them); landing hero is a centered round logo followed by a photo mosaic (src/assets/landing-*.jpg, bundled files so the exported zip is self-contained).
- App icons are circular PNGs with transparent corners; the maskable icon puts the circle on navy so phones keep it round.
- Product cards are compact: 4:3 rounded object-cover centered image, one-line title; install button always shows (manual instructions when no native prompt).

- Cart payment options come from cartProviderSupport (src/lib/payment-availability.ts), shared with server checkout; unsupported providers stay visible but disabled with the blocking store named.
- Admin "Utilisateurs" tab merges profiles, store owners and the admin; tapping a name opens a password dialog to toggle the blue badge.
- The presentation page lists products only through bestProducts (src/lib/order-tracking.ts); the full catalogue is for signed-in users.
- Badges, delivery progress and claims are written only by /api/public/shop-orders (Firebase rules deny client writes to `badges` and order nodes); never write them from the browser.
- An open claim (`order.claim.status === "open"`) freezes escrow release in src/lib/escrow-logic.ts until the admin decides.
- AI runs on Groq (user's choice, not the Lovable AI Gateway): /api/public/shop-ai reads GROQ_API_KEY (optional GROQ_MODEL) server-side and requires a Firebase caller.
- Firebase data is parsed with a zod schema where it is read (`admin.read`, src/lib/firebase-read.ts), never cast; payment transactions go through `decodeShopState`, which writes unknown or malformed records back unchanged.
- Use `sortedBy`, not `toSorted` (old phones); never pass `undefined` to Firebase `set`/`update`.
- Each store page shows StoreAssistant (mode "store" of /api/public/shop-ai), scoped server-side to that store's public record and products; signed-out visitors see the greeting and a sign-in button because the AI endpoint requires a Firebase caller.
- AI product creation fills the seller's product form (AiProductDraft); the seller still saves it, so store ownership checks stay in the existing save path.
- No MCP server: Firebase sign-in has no supported authenticated MCP recipe here, so product creation from external assistants (Claude) is not exposed.
