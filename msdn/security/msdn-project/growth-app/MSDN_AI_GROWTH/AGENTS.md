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
- **AI.** Text requests run server-side through the provider router: Groq is preferred (`AI_PROVIDER=groq`), Gemini 2.5 Flash is the first fallback when Groq is limited or unavailable, and Lovable is a later fallback when configured. Keep all provider keys out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules (MSDN AI GROWTH)

- Data lives in the user's Firebase **Realtime Database** (not Firestore) through REST in `src/lib/growth/fire.server.ts`, under the `msdn_ai_growth` node; files live in **Cloudinary** (`src/lib/growth/cloudinary.server.ts`), not Firebase Storage. Do not add Lovable Cloud/Supabase, Firestore or Firebase Storage. Why: the founder requires the existing MS DIGITAL NETWORK Firebase RTDB and Cloudinary.
- Every server entry point calls `requireFounder(request)` (Firebase ID token checked with Google, then founder UID or `founder` claim). The browser never reads the database directly. Why: founder-only private platform.
- All app actions go through `handleAction` in `src/lib/growth/actions.server.ts`, exposed by `/api/app`; the assistant's tools call the same function. Why: one code path for UI and AI actions.
- A post becomes `PUBLISHED` only in `publisher.server.ts` after Telegram returns message ids; claim with `claimDoc` before sending. Why: no unconfirmed or duplicate publications.
- AI calls go through `src/lib/growth/ai.server.ts`; the Worker config sets `AI_PROVIDER=groq`. Configure `GROQ_API_KEY` and `GEMINI_API_KEY`/`GEMINI_API_KEYS`; after Groq quota or provider failure, the router tries `gemini-2.5-flash`, then optional Lovable. Why: Growth AI must continue safely when Groq reaches a limit.
- Scheduled publishing uses the Cloudflare D1 queue and the Worker Cron Trigger. Realtime Database remains the source of truth for existing business data; D1 stores task reservations and execution history. Atomic claims prevent duplicate publications.
- UI copy is French; Telegram is the only social platform. Why: explicit product scope.
- AI usage (calls, tokens) is only counted in `usage.server.ts`; there is no application-side cap. Limits and credits depend on the active provider.
- `errorResponse` sends a missing-configuration `AppError` (503) as HTTP 409. Why: the preview treats any 503 from `/api/*` as a crashed dev server.
