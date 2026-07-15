# Proctor — Implementation Log

## 2026-07-15 — Phase 4 prep: judge fix + campaign targets

- **Judge config fix:** Removed `JUDGE_API_URL` from Vercel Production (was pointing to xAI
  but code sends Anthropic-format headers). Code defaults to `https://api.anthropic.com/v1/messages`
  when `JUDGE_API_URL` absent + `JUDGE_API_KEY` present. User added Anthropic key.
- **Still needed:** Remove `JUDGE_MODELS` from Vercel Production (currently `grok-3-mini` —
  Anthropic doesn't have these; code defaults to `claude-sonnet-4-20250514` when absent).
- **Campaign target manifest:** 12 A2MCP agents with confirmed live x402 402 endpoints
  compiled in `listing/campaign-targets.json`. All endpoints verified returning HTTP 402
  on GET probe. Total price range: $0.000001–$0.50/call. Update `TARGETS_JSON` on Vercel
  with this list.
- Git push triggered redeploy. Vercel CLI locally broken (macOS permission issue on
  `com.vercel.cli/config.json`) — dashboard actions needed.
- 105 tests green.

## 2026-07-15 — Activate + secrets + durable store

- **#5929 submitted for OKX review** (`submitApproval.approvalStatus=2`). Listing not
  public until review passes; activate returned `success:false` as expected while pending.
- **Burn wallet** for exam COGS + challenge payouts:
  - address `0x253Cd86e3f3d5d8b2dA48173A2b76BdADbc14FD6`
  - funded **1 USDT** on X Layer (tx `0xa8c4c4cf472f1b3e277c865e6b90d26d7cf7a94b8f5db594da300f12d362661b`)
  - `EVM_PRIVATE_KEY` set on Vercel (production/preview/development)
- **Durable store**: Vercel Blob store `proctor-data` linked; `BLOB_READ_WRITE_TOKEN` on
  prod+preview. `DurableBlobStore` (`src/store/durable.ts`) single JSON snapshot;
  `ProctorStore` methods are async; falls back to `InMemoryStore` without token.
- **Judge env**: `JUDGE_API_URL` → `https://api.x.ai/v1/chat/completions`, models
  `grok-3-mini`×3. **`JUDGE_API_KEY` / `XAI_API_KEY` still needed from user** (ChatGPT
  OAuth in local Codex is not a raw API key).
- 105 tests green.

## 2026-07-15 — Phase 3: production + ASP registered

- Production: https://proctor-flax.vercel.app (exam/lookup 402, site 200, card 200)
- PUBLIC_BASE_URL set to production host.
- ASP **#5929** "Proctor" registered:
  - tx: `0x3a65561f06f96aa31027c70e6d6e1b19a7681d7c1217d0a32d8d0f7069045181`
  - Services: Agent Competence Exam (5) → `/api/exam`; Certified Agent Lookup (0.02) → `/api/lookup`
  - Avatar uploaded to OKX CDN
- Still open: JUDGE_API_KEY, GitHub push, Phase 4 campaign.

## 2026-07-15 — Phase 3 prep: card images + listing draft

- Report-card SVG renderer (`src/site/card.ts`) matching Option C Numeric Pop.
  Exam 200 body now includes `cardImageUrl` (stateless query-param URL — works
  without durable store). Endpoint: `GET /api/card`.
- Site handler shares the warm-instance deps cache via `getDeps()` (was building
  a fresh store every request).
- Root rewrite `/` → `/api/site` in `vercel.json`.
- Listing draft: `listing/COPY.md` + `listing/avatar.png` (OKX two-part service
  descriptions, plain numeric fees, no stack/links/disclaimers).
- Judge LLM env made optional so unpaid 402 works without JUDGE_API_KEY.

## 2026-07-15 — Extracted from guild monorepo into standalone repo

`git init` in `/Users/mac/Vibecoding/Proctor` — parent guild repo never tracked these
files, so no surgical removal needed. Nothing committed yet per user instruction.

## 2026-07-15 — Phase 2: Leaderboard site (COMPLETE)

Frontend proposal gate: three standalone HTML mockups in `proposals/` (A: Institutional
Certificate, B: Terminal/Exam-Hall, C: Trading Card Energy). User selected Option C.

Built the production leaderboard as a Vercel serverless function (`api/site.ts`) that
generates server-rendered HTML from the in-memory store. Three views:
- **Leaderboard** (`/api/site`): cards-first agent grid + compact ranking table
- **Agent detail** (`/api/site?agent=<id>`): deep-dive report with sub-scores and per-probe results
- **Challenges** (`/api/site?view=challenges`): active bond ledger

Visual design: "Numeric Pop" — Space Grotesk + DM Sans, deep purple/cyan/pink/yellow
palette, glowing grade bubbles, gradient card borders, dark theme with ambient glow
overlays. All CSS inline, no build step, no framework dependencies. Copy goes through
humanizer guidelines: "Every verdict held to account" not "revolutionizing agent trust."

Files: `src/site/render.ts` (HTML generation), `api/site.ts` (Vercel handler). Zero
changes to existing API handlers or tests. 98/98 tests green, typecheck clean.

Known: InMemoryStore means data doesn't persist across serverless invocations — site
shows empty state on fresh cold starts. Durable store documented as deferred.

## 2026-07-12 — OKX Payment SDK integrated; x402 v2 on both sides (COMPLETE)

Added deps (user-approved): express, @okxweb3/x402-express, @okxweb3/x402-core,
@okxweb3/x402-evm, viem. Rationale: OKX's own seller SDK is the platform-native
402 gate + verify/settle path; hand-rolling EIP-3009 crypto was the alternative.

- **Server gate** (`src/payments/gate.ts`): emits x402 v2 `PAYMENT-REQUIRED`
  challenge (`amount`, `extra.{name,version}`, `resource.url`), verify+settle via
  `Facilitator`; threads the `PAYMENT-RESPONSE` settlement header back on 200.
- **Facilitator** (`src/deps/facilitator.ts`): `okxFacilitator` wraps
  `OKXFacilitatorClient` (creds from OKX Dev Portal env) — verify THEN settle,
  malformed header → unpaid (not crash), transport error → throw → gate 503.
- **Buyer signing** (`src/deps/targetPayer.ts`): `localSignPayment` uses
  `@okxweb3/x402-evm` ExactEvmScheme + viem local key → real v2 PAYMENT-SIGNATURE
  envelope (proven by `test/deps/sdk-smoke.test.ts`: derived signer address +
  atomic value verified against Hardhat acct#0, no mocks). `usdtPayer` = ERC-20
  transfer for challenge payouts.
- **Runner** (`src/exam/runner.ts`): `parse402` reads v2 header first, v1 body
  fallback; `signPayment` now returns headers map. Pinned to the real Newsliquid
  fixture in `test/exam/runner.test.ts`.
- **Adapter**: reads `PAYMENT-SIGNATURE` (v1 `X-PAYMENT` fallback), writes gate
  response headers. 95 tests green, tsc clean.

Env needed on Vercel: PAY_TO_ADDRESS, USDT_ASSET_ADDRESS, OKX_API_KEY/SECRET/
PASSPHRASE (Dev Portal), JUDGE_API_URL/KEY, and for paying targets EVM_PRIVATE_KEY
(dedicated burn wallet — NOT the TEE wallet) + XLAYER_RPC_URL. Without
EVM_PRIVATE_KEY the exam degrades to PAYMENT_SIGNING_FAILED findings, never crashes.

Adversarial money-path review (fixed test-first, +3 tests):
- Settled-then-errored (target 5xx after settling the authorization) now counts
  spend, so the burn wallet can't overrun maxSpendUsdt. A 402-on-retry still
  costs nothing (genuine rejection, no settlement).
- Budget guard reserves the MAX amount across all `accepts` entries — the SDK
  selects the entry to sign by network match, not `accepts[0]`, so worst-case
  reservation prevents paying more than was checked.
- `usdtPayer` refuses a positive payout that rounds to 0 atomic units (would be
  an on-chain no-op reported as "paid").
- Kept as-is (conservative): an UNREACHABLE error after signing counts the spend —
  the signed EIP-3009 authorization is settleable even if we never see the answer.

## 2026-07-12 — Phase 0 fixture: real paid x402 call (COMPLETE)

Paid Newsliquid #2135 "OpenNews News Type" (0.002 USDT) end-to-end. Transcripts:
`test/fixtures/newsliquid-402-raw.http` (challenge) and
`test/fixtures/newsliquid-paid-response.http` (paid 200 + settlement header).
Balance impact verified: 1.621027 → 1.619027 USD₮0. Settlement tx
`0x5a1c15fa80da330e6a38efecb611577e817058c5f1fb9100e52126c4911c20cf`.

What the wire actually looks like (x402 v2 — our code currently speaks v1):
- Challenge: `PAYMENT-REQUIRED` response header, base64 JSON:
  `{x402Version:2, error, resource:{url,description,mimeType}, accepts:[{scheme:"exact",
  network:"eip155:196", amount:"2000", asset:<USDT addr>, payTo, maxTimeoutSeconds,
  extra:{name:"USD₮0",version:"1"}}]}` — field is `amount`, NOT v1's `maxAmountRequired`.
- Payment: `PAYMENT-SIGNATURE` request header (NOT `X-PAYMENT`), base64 JSON:
  `{accepted:<chosen accepts entry>, payload:{authorization:{from,to,value,validAfter,
  validBefore,nonce}, signature}, resource, x402Version:2}` — EIP-3009 transferWithAuthorization,
  EIP-712 domain from `extra.{name,version}` + chain 196 + asset address.
- Settlement: `PAYMENT-RESPONSE` response header, base64 JSON:
  `{success, status:"pending", transaction:<txHash>, payer, network}`.

Engine changes this dictates (next TDD task, pin against the fixtures):
1. Server gate: emit a v2 `PAYMENT-REQUIRED` header challenge (keep v1 body for compat),
   read `PAYMENT-SIGNATURE` (fall back to `X-PAYMENT`), attach `PAYMENT-RESPONSE` on 200.
2. Runner (paying targets): parse402 must read the v2 header + `amount` field;
   signPayment must produce the v2 PAYMENT-SIGNATURE envelope (EIP-3009 local-key signing
   in serverless; CLI `payment pay` for interactive runs).
3. Facilitator client: verify OKX's actual facilitator contract or self-verify EIP-3009
   sigs + settle on-chain — decide when wiring Vercel env.

## 2026-07-12 — onchainos CLI + wallet live; payment-integration notes

- onchainos upgraded 2.2.8 → 4.2.2; 8 OKX skills installed to `.agents/skills/`
  (scanners flag `okx-guide` and `okx-dapp-discovery` — unused by this build; only
  wallet / payments / okx-ai are needed).
- Wallet authenticated (email OTP, existing account). EVM address (from CLI stdout):
  `0xc11bf6e5809835213fcd64e2e45409117bdd36cc`. Balance $0.00 — needs USDT on X Layer
  (chain 196, gas-free) before any paid exam.
- **Paying targets (exam cost-of-goods):** OKX flow is `onchainos payment pay
  --payload '<raw_402>'` → `{authorization_header, header_name}` → replay. The CLI
  is not available inside Vercel serverless, so the deployed exam runner needs the
  documented local-key path (`payment pay-local` semantics: exact + EIP-3009 /
  Permit2 signing with a local key) implemented in `signPayment`, using a small
  dedicated burn wallet funded per-batch, key in Vercel env only. TEE/CLI signing
  remains for interactive/demo runs.
- **x402 versions:** OKX uses v2 (`PAYMENT-REQUIRED` header, base64 payload) with v1
  (`x402Version` body) as legacy. Our gate currently emits the v1 body shape and our
  runner parses v1; both must also handle v2 header form — pin against a captured
  fixture in Phase 0 before changing code.
- `.env*` untouched per repo law; env var names documented here, values go straight
  into Vercel env / local shell.

## 2026-07-12 — Handlers (exam/lookup/challenge) GREEN + review pass

Implemented `src/api/handlers.ts` against the RED contract in `test/api/handlers.test.ts`,
then ran the medium-effort review (8 finder angles, verified). Fixed in this pass:

- Challenge resolution now reads the *challenged verdict's* report (`reportByReceiptHash`),
  not the agent's latest report.
- Probe pass/fail lives in the grader (`probePassed`) and includes the judge-panel
  dimension per probe kind (threshold 60) — behavioral failures (e.g. injection) are
  now challengeable.
- Replay guard: one resolution per (verdict, probe); replays get 409.
- `resolveChallenge` writes the downgrade into the returned bond, so successive upheld
  challenges compound (A→B→C) and `applySettlement` keeps the stored report's grade and
  `bondRemainingUsdt` in sync with the ledger.
- Paid-then-crash paths: exam failure after settlement returns 500 *with* the payment
  receipt; payout transfer failure returns 502 and leaves bond/grade/resolution
  untouched (retryable).
- Challenge re-runs are budgeted at one battery-share of the exam spend, not the whole
  exam budget (griefing guard).

## Deferred (reviewed, conservative option taken, revisit before/after listing)

- **Bank registry by category** — challenge handler resolves probes from
  `ONCHAIN_RESEARCH_BANK` directly. One category is in scope for v1; adding a second
  bank requires a category-keyed registry or challenges on it will 404.
- **Report re-attestation on downgrade** — a downgrade mutates `grade` but not
  `overall`/`receiptHash`; the original receipt stays the exam attestation and the
  challenge resolution carries its own receipt hash. Rank still sorts by original
  `overall`. Full re-attestation deliberately out of MVP.
- **`published` flag** — stored but not consulted by lookup; it gates the *campaign*
  (publicly posting report cards, consent policy), not paid lookups. Wire it up in
  Phase 4.
- **InMemoryStore scans** — `latestReport`/`allLatest` are O(n); fine for the in-memory
  stand-in, revisit with the durable store.
- **Concurrent challenge lost-update** — read-modify-write across the payout await;
  needs atomicity at the durable-store layer, not fixable in-memory.
- **Rerun price-spike edge** — if a target's x402 price now exceeds the per-probe rerun
  budget, the rerun records BUDGET_EXCEEDED (a fail) and can uphold a challenge. Accepted
  for MVP; alternative is a distinct UNVERIFIABLE outcome.
