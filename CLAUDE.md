# CLAUDE.md — ImageCrafter

ImageCrafter (imagecrafter.app) is a Xenco Labs product: upload a photo of a
person, pet, couple or family, and it renders a styled portrait (Renaissance,
royal, Egyptian, elven, comic-hero, etc.). The free preview is watermarked;
customers pay to download the clean image, or to have it printed and shipped.

This file is the ground truth for working on this repo. If something here
conflicts with what you observe in the running system, the running system wins —
flag the conflict and fix this file.

---

## Stack (verified)

- **Frontend + backend:** Next.js 15 (App Router) + React 19, TypeScript.
- **Hosting:** Vercel, project `imagecrafter` (`prj_4s95b7wRM8Bz5jFyHuPKaembRBbG`),
  team `xencolabs`. Production deploys automatically from `main`. Aliases:
  imagecrafter.app, www.imagecrafter.app.
- **Repo:** `xenflashbox/imagecrafter` (GitHub). `main` is the production branch.
- **DB:** Neon Postgres via Prisma 6. ORM datasource is `env("DATABASE_URL")`
  only (no `directUrl`). See "The shared database" below — this is the single
  most important operational fact in the repo.
- **Auth:** Clerk (`@clerk/nextjs`). Guests can upload and generate without an
  account (`PREVIEW_FREE_LIMIT` free previews, then social sign-in). Unknown
  URLs currently redirect to `/sign-in` instead of returning 404.
- **Secrets:** Infisical is the source of truth. Vault `imacrafter-production`
  (slug `imagecrafter-production-67f-a`). Never hardcode secrets; never paste a
  secret value into a transcript. If a credential leaks into a transcript, Xen
  rotates it himself — do not rotate it for him.
  **Any write to the vault re-syncs every production env var in Vercel from the
  vault, blank values included** (sync `imagecrafter-infriscal-sync-vercel`,
  path `/`). Never set a production value in Vercel alone; it will be
  overwritten. It takes effect on the next deploy.
- **Storage:** Cloudflare R2. Previews and uploads live in the public bucket
  `imagecrafter-prod` (images.imagecrafter.app). Unwatermarked hi-res files live
  in the private bucket `imagecrafter-hires` (`R2_HIRES_*`, no public domain)
  and are served only by signed URL; references look like `r2-private://…`.
- **Image generation:** a SEPARATE service, not this repo — see below.

## The image-generation service (separate repo)

The actual image models live behind `image-gen.xencolabs.com`, built from the
`gemini-image-gen` repo and run on the self-hosted cluster. It is an MCP + REST
service shared by ImageCrafter AND BlogCraft AND other Xenco blogs. ImageCrafter
calls it over HTTP; it does NOT contain provider SDKs itself.

- Health: `GET /health` reports every provider's `enabled`/`healthy` state and,
  via the credit watchdog, funded balances (e.g. Higgsfield credits).
- Providers today: Gemini (nano-banana, primary for stand-in scene generation),
  OpenAI/GPT (secondary), Higgsfield (funded, fallback). Kling was DROPPED from
  the critical path. Gemini native key is live and working.
- A credit-balance **watchdog** exists (`/api/v1/watchdog/status`, `/run`). This
  protects all shared-DB consumers from the Oct 2026 incident where every
  provider hit $0 and failed silently for a week. Do not remove it.

Replicate is the ONE provider ImageCrafter calls directly (not via image-gen),
and ONLY for two things: the subject swap (`openai/gpt-image-2`, see `SWAP_MODEL`) and
the print-only ×4 upscale (`REPLICATE_UPSCALE_MODEL`, with retry). BlogCraft does
not use Replicate.

## The generation pipeline (two-step, best-of-N)

1. Analyze the uploaded photo (Anthropic vision) — subject kind, coloring, age.
2. Generate N generic "stand-in" scenes in the chosen style (via image-gen).
3. Swap the real subject onto the best stand-in (Replicate, `openai/gpt-image-2`).
4. Store the clean native ~1MP output as the hi-res SOURCE, watermark the preview.
   **The preview path does NOT upscale** — see next section.

Runs asynchronously (Next `after()`), phone-lock-proof. Portrait status:
`pending` → `analyzing` → `preview` (or `failed`), then `purchased` after payment.
Key files: `lib/services/portrait-generation.ts` (orchestration),
`replicate-portrait.ts` (swap + upscale), `portrait-fulfillment.ts` (post-purchase),
`portrait-analysis.ts`, `preview-gate.ts`, `watermark.ts`, `file-storage.ts`.

## Upscale is POST-PURCHASE (do not move it back)

The free preview is NOT upscaled. Upscaling every free preview (as the old code
did) paid to 4K images that are given away, and its shared-pool CUDA OOM failed
otherwise-finished portraits under ad load. The correct model, now in place:

- **Digital purchase** → deliver the native ~1MP hi-res as-is (`ensureDigitalHiRes`).
  The swap model has no higher resolution; ~1MP is a correct screen/social file.
- **Print purchase** → ~1MP can't print at 300dpi, so a print SKU upscales ×4
  (`ensurePortraitUpscaled`) in the Stripe webhook BEFORE submitting to the print
  provider. If the upscale fails, it does NOT ship a low-res print — it flags
  `submission_blocked_pending_upscale` for manual retry via `/api/print/order`.
- `Portrait.hiResUpscaledAt`: null = native/digital-grade; set = ×4 print-grade.
  Idempotent across Stripe webhook replays.

`REPLICATE_UPSCALE_MODEL` pins the upscaler (unversioned `owner/model` routes to
Replicate's shared GPU pool — the OOM source). Print upscaler is real-esrgan;
moving to a detail-restoring model (clarity-upscaler) is a one-line env swap,
worth doing before the first print sale.

## The shared database (READ THIS BEFORE ANY DB OR DEPLOY WORK)

ImageCrafter's data lives in Neon project `winter-dust-08466865`, database
`neondb`, **schema `imagecrafter`**, tables prefixed `ic_` (`ic_User`,
`ic_Portrait`, `ic_Order`, …). This Neon server is SHARED with other Xenco
properties (BlogCraft, LaunchCraft, Diabetes Compass, others) — each in its own
schema/database on the same server.

Hard rules:
- `DATABASE_URL` in Vercel is a plain **encrypted** env var set from Infisical —
  NOT a Neon-store-managed var. Keep it that way. A store-managed `DATABASE_URL`
  gets silently overwritten to the wrong database on any Neon role-password
  rotation (this happened 2026-11-06; it pointed at `documenso`). If you ever see
  `DATABASE_URL` with a store `contentHint`, fix it: set it as a plain encrypted
  var from Infisical and redeploy.
- The app connects as scoped role `imagecrafter_app` (not the DB owner).
- Neon DDL / destructive SQL on the shared DB is NEVER run autonomously. Ask Xen
  first, and prefer additive, idempotent migrations (`ADD COLUMN IF NOT EXISTS`).
- Migrations live in `prisma/migrations/*.sql` and must target the `imagecrafter`
  schema explicitly (`imagecrafter."ic_Portrait"`).

## Deploy workflow

- Branch off `main` (never commit to `main` directly). Open a PR for review.
- Typecheck before pushing: `npx tsc --noEmit -p tsconfig.json` must be 0 errors.
- Merge → Vercel auto-deploys `main` to production. Verify the deploy:
  `GET /api/health` returns the new commit SHA, and a DB-backed route
  (`/api/portraits/style-packs`) returns 200 with real rows.
- If a migration is part of the change, it must be applied to prod BEFORE the
  code that needs it deploys.
- GitHub GraphQL is blocked in agent sessions — use `gh api repos/...` (REST) for
  PRs and merges, not `gh pr create`.

## Hard engineering rules (Xenco non-negotiables)

- **No mock data, no mock fallbacks, no quick fixes.** If a path can't be made
  real, it waits. Nothing a customer pays for may map to a delivery you can't
  fulfill.
- Schema-first. Services-layer-always (`lib/services/`). Prices come from Stripe,
  never hardcoded in the frontend (`lib/services/pricing.ts`).
- Error handling: log with context, fail honestly, never hide a failure behind a
  fake success. The whole reason this product lost two months was silent failures.
- American English spellings in all user-facing copy.
- Verify changes against the running system before reporting done.

## Email / marketing (in flight)

Target state: **Mautic only, no Listmonk.** `lib/services/listmonk.ts` still
exists and is being retired in favor of `mautic.ts` / `mautic-delivery.ts`. Goal:
Mautic exit popups for newsletter signup, a 10% discount for signing up, and
follow-up drip campaigns. Confirm current wiring before assuming either is live.

## Known context

- Print checkout is OPEN since 2026-12-19 (`STRIPE_DIRECT_PRINT_CHECKOUT_ENABLED=true`
  in the vault). Print sessions run as ordinary Stripe Checkout outside Managed
  Payments (which rejects shipping addresses) with `automatic_tax` on. Stripe Tax
  has no registrations yet, so no sales tax is collected until one is added. No
  print has ever been paid for and shipped end to end.
- Checkout accepts promotion codes. `WELCOME10` (10% once, first purchase) is the
  newsletter welcome code. A 100%-off code will NOT settle: the webhook requires
  `payment_status === "paid"` and a payment intent.
- The natural pet styles (Oil on Canvas, Watercolor) currently return the source
  photo on a painted backdrop rather than a painted animal. This, not checkout,
  is the main product problem as of 2026-12-19.

- Launched ~Sept 2026. Through late 2026, effectively one real sale (Xen's own
  test). The diagnosed cause was NOT branding/messaging but: silent provider
  credit exhaustion (now watchdog-protected), no retry/failover (now Gemini→GPT),
  pre-purchase upscale OOM (now post-purchase), and a forced-login wall that may
  be suppressing the funnel. See the Project docs for the full conversion diagnosis.
- `.claude/` in this repo contains a large "DevMaestro/hub orchestrator" agent
  framework and an older CLAUDE.md describing `@dm-*` agents and
  `mcp__ultra_orchestrator__` tools. Those tools are not available in a normal
  Claude Code / admin session and that routing system is not how work gets done
  here. Ignore it; work directly with the real tools (Vercel, Neon, Infisical,
  GitHub, the browser, image-gen's API). This file supersedes it.
