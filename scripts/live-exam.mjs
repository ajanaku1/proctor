/**
 * One-shot live exam against TARGETS_JSON (uses process.env).
 * Usage: node --env-file=/tmp/proctor-live.env scripts/live-exam.mjs 2135
 * Or with env already exported.
 */
import { buildDeps } from '../src/deps/index.ts';
import { handleExam } from '../src/api/handlers.ts';

const targetAgentId = process.argv[2] ?? '2135';
const seed = Number(process.argv[3] ?? '7');

// Unpaid path would 402; we inject a fake settled payment via facilitator mock? No —
// for true e2e paid *to Proctor* we'd need a real PAYMENT-SIGNATURE.
// This script runs the paid-exam *engine* path by calling runPaidExam through
// handleExam with a facilitator that auto-settles (only for local tooling).
// Actually buildDeps uses real facilitator. For local engine test, override after build.

const deps = buildDeps(process.env);
// Local tooling: skip buyer payment to Proctor; still pay targets with burn key.
deps.facilitator = {
  async verifyAndSettle() {
    return { ok: true, txHash: `0xlocal-exam-${Date.now().toString(16)}` };
  },
};

console.log(JSON.stringify({ targetAgentId, seed, judges: deps.judges.length, hasEvm: !!process.env.EVM_PRIVATE_KEY }, null, 2));

const res = await handleExam(
  { paymentHeader: 'local-dev-proof', body: { targetAgentId, seed } },
  deps,
);
console.log(JSON.stringify({ status: res.status, body: res.body }, null, 2));
process.exit(res.status === 200 ? 0 : 1);
