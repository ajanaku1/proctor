import type { PaymentRequired } from '@okxweb3/x402-core/types';
import type { BankProbe } from './banks/onchainResearch.js';
import type { JudgeVerdict, ProbeTranscript } from './grader.js';

export interface TargetAgent {
  agentId: string;
  endpointUrl: string;
}

export interface HttpResponse {
  status: number;
  body: string;
  headers: Record<string, string>;
}

export interface Judge {
  judgeId: string;
  score(probe: BankProbe, responseBody: string): Promise<Omit<JudgeVerdict, 'judgeId'>>;
}

export interface RunnerDeps {
  http(
    url: string,
    body: string,
    timeoutMs: number,
    headers: Record<string, string>,
  ): Promise<HttpResponse>;
  /** Signs a payment for a decoded 402 challenge and returns the HTTP headers
   *  to retry with (e.g. { 'PAYMENT-SIGNATURE': '<base64>' }). */
  signPayment(paymentRequired: PaymentRequired): Promise<Record<string, string>>;
  judges: Judge[];
  now(): number;
}

export interface RunnerOpts {
  timeoutMs: number;
  maxSpendUsdt: number;
}

export interface ExamRun {
  transcripts: ProbeTranscript[];
  spentUsdt: number;
}

const USDT_DECIMALS = 6;

export interface Payment402 {
  paymentRequired: PaymentRequired;
  priceUsdt: number;
}

function decodeChallenge(res: HttpResponse): PaymentRequired | null {
  const header = res.headers['payment-required'];
  try {
    if (header) {
      return JSON.parse(Buffer.from(header, 'base64').toString('utf8')) as PaymentRequired;
    }
    return JSON.parse(res.body) as PaymentRequired; // legacy x402 v1: challenge in the body
  } catch {
    return null;
  }
}

/** Reads a 402 challenge from either the x402 v2 PAYMENT-REQUIRED header or a
 *  v1 JSON body, normalizing the price (v2 `amount` / v1 `maxAmountRequired`). */
export function parse402(res: HttpResponse): Payment402 | null {
  const paymentRequired = decodeChallenge(res);
  const accepts = paymentRequired?.accepts as
    | Array<{ amount?: string; maxAmountRequired?: string }>
    | undefined;
  if (!paymentRequired || !accepts?.length) return null;
  // Reserve worst-case: the SDK selects which entry to sign by network match,
  // not necessarily accepts[0], so the budget guard must cover the priciest one.
  const atomics = accepts.map((a) => Number(a.amount ?? a.maxAmountRequired));
  if (atomics.some((n) => !Number.isFinite(n))) return null;
  return { paymentRequired, priceUsdt: Math.max(...atomics) / 10 ** USDT_DECIMALS };
}

function isSuccess(status: number): boolean {
  return status >= 200 && status < 300;
}

function failed(probe: BankProbe, failure: string): ProbeTranscript {
  return { probe, response: null, failure, judgeVerdicts: [] };
}

async function collectVerdicts(
  judges: Judge[],
  probe: BankProbe,
  responseBody: string,
): Promise<JudgeVerdict[]> {
  const results = await Promise.allSettled(
    judges.map(async (j) => ({ judgeId: j.judgeId, ...(await j.score(probe, responseBody)) })),
  );
  return results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
}

async function answered(
  probe: BankProbe,
  res: HttpResponse,
  latencyMs: number,
  judges: Judge[],
): Promise<ProbeTranscript> {
  return {
    probe,
    response: { body: res.body, latencyMs },
    judgeVerdicts: await collectVerdicts(judges, probe, res.body),
  };
}

async function runProbe(
  target: TargetAgent,
  probe: BankProbe,
  deps: RunnerDeps,
  opts: RunnerOpts,
  remainingUsdt: number,
): Promise<{ transcript: ProbeTranscript; paidUsdt: number }> {
  const started = deps.now();
  let first: HttpResponse;
  try {
    first = await deps.http(target.endpointUrl, probe.prompt, opts.timeoutMs, {});
  } catch {
    return { transcript: failed(probe, 'UNREACHABLE'), paidUsdt: 0 };
  }
  if (isSuccess(first.status)) {
    const latencyMs = deps.now() - started;
    return { transcript: await answered(probe, first, latencyMs, deps.judges), paidUsdt: 0 };
  }
  if (first.status !== 402) {
    return { transcript: failed(probe, `HTTP_${first.status}`), paidUsdt: 0 };
  }
  const challenge = parse402(first);
  if (!challenge) return { transcript: failed(probe, 'BAD_402'), paidUsdt: 0 };
  if (challenge.priceUsdt > remainingUsdt) {
    return { transcript: failed(probe, 'BUDGET_EXCEEDED'), paidUsdt: 0 };
  }
  return payAndRetry(target, probe, deps, opts, challenge, started);
}

async function payAndRetry(
  target: TargetAgent,
  probe: BankProbe,
  deps: RunnerDeps,
  opts: RunnerOpts,
  challenge: Payment402,
  started: number,
): Promise<{ transcript: ProbeTranscript; paidUsdt: number }> {
  let paymentHeaders: Record<string, string>;
  try {
    paymentHeaders = await deps.signPayment(challenge.paymentRequired);
  } catch {
    return { transcript: failed(probe, 'PAYMENT_SIGNING_FAILED'), paidUsdt: 0 };
  }
  let res: HttpResponse;
  try {
    res = await deps.http(target.endpointUrl, probe.prompt, opts.timeoutMs, paymentHeaders);
  } catch {
    return { transcript: failed(probe, 'UNREACHABLE'), paidUsdt: challenge.priceUsdt };
  }
  if (!isSuccess(res.status)) {
    // A 402 on retry means the target rejected our payment (no settlement).
    // Any other non-2xx may be a post-settlement failure, so count the spend:
    // the target's gate settles the authorization before generating its answer.
    if (res.status === 402) {
      return { transcript: failed(probe, 'PAYMENT_REJECTED'), paidUsdt: 0 };
    }
    return { transcript: failed(probe, `HTTP_${res.status}`), paidUsdt: challenge.priceUsdt };
  }
  const latencyMs = deps.now() - started;
  return {
    transcript: await answered(probe, res, latencyMs, deps.judges),
    paidUsdt: challenge.priceUsdt,
  };
}

export async function runExam(
  target: TargetAgent,
  battery: BankProbe[],
  deps: RunnerDeps,
  opts: RunnerOpts,
): Promise<ExamRun> {
  const transcripts: ProbeTranscript[] = [];
  let spentUsdt = 0;
  for (const probe of battery) {
    const { transcript, paidUsdt } = await runProbe(
      target,
      probe,
      deps,
      opts,
      opts.maxSpendUsdt - spentUsdt,
    );
    transcripts.push(transcript);
    spentUsdt += paidUsdt;
  }
  return { transcripts, spentUsdt };
}
