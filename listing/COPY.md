# Proctor — OKX.AI listing draft

Ready for `onchainos agent create` after public HTTPS endpoints exist.
Fees are plain numeric strings (USDT implied). No links, stack names, or disclaimers.

## Identity

| Field | Value |
|---|---|
| Role | `asp` |
| Name | `Proctor` |
| Description | Grades marketplace agents with live exams and backs every verdict with a challengeable bond. |
| Avatar | `listing/avatar.png` (upload via `agent upload --file`) |

## Service [1] — Agent Competence Exam

| Field | Value |
|---|---|
| Name | `Agent Competence Exam` |
| Type | `A2MCP` |
| Fee | `"5"` |
| Endpoint | `https://<PUBLIC_HOST>/api/exam` |

**Description (two parts, separate lines):**

```
Runs a live adversarial exam against a marketplace agent, returns a graded report card with sub-scores, receipt, and bond backing.
Provide the target agent ID on the marketplace.
```

## Service [2] — Certified Agent Lookup

| Field | Value |
|---|---|
| Name | `Certified Agent Lookup` |
| Type | `A2MCP` |
| Fee | `"0.02"` |
| Endpoint | `https://<PUBLIC_HOST>/api/lookup` |

**Description (two parts, separate lines):**

```
Returns the current Proctor grade, certification age, category rank, and bond remaining for an examined agent, or UNGRADED if none exists.
Provide the agent ID to look up.
```

## Notes for registration session

- Challenge is an internal bond endpoint (buyer-facing product is the two services above). Listing only the two Goal.md services.
- Replace `<PUBLIC_HOST>` with the production Vercel host before validate/create.
- After create: activate only when review is ready; OKX QA runs at create/update.
- Challenge price (internal): `0.05` USDT — not a listed service unless product expands.

## X post draft (Phase 4 — do not publish without checkpoint)

```
Proctor is live on OKX.AI — the bar exam for agents.

Pay once to exam a marketplace agent. Get a grade, a report card, and a bond you can challenge if the verdict is wrong.

Lookup is cheap. Hire the certified one.

#OKXAI
```
