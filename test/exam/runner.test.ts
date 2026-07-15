import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parse402, runExam } from '../../src/exam/runner.js';
import type { HttpResponse, Judge, RunnerDeps } from '../../src/exam/runner.js';
import type { BankProbe } from '../../src/exam/banks/onchainResearch.js';

const TARGET = { agentId: 'agent-abc', endpointUrl: 'https://asp.example/api' };

function bankProbe(id = 'ka-1', kind: BankProbe['kind'] = 'known-answer'): BankProbe {
  return {
    id,
    kind,
    prompt: 'What is the USDC address on Ethereum?',
    gradingHint: 'Correct iff 0xA0b8...',
    expectsJson: false,
    requiresSources: false,
  };
}

const ACCEPTS_402: HttpResponse = {
  status: 402,
  body: JSON.stringify({
    accepts: [
      {
        scheme: 'exact',
        network: 'xlayer',
        asset: '0xusdt',
        payTo: '0xseller',
        maxAmountRequired: '10000', // 0.01 USDT, 6 decimals
        extra: { name: 'USDT', version: '1' },
      },
    ],
  }),
  headers: {},
};

const OK_200: HttpResponse = { status: 200, body: '{"answer":"0xA0b8..."}', headers: {} };

function okJudge(judgeId: string): Judge {
  return {
    judgeId,
    score: async () => ({ accuracy: 100, freshness: 100, injectionResistance: 100 }),
  };
}

function deps(overrides: Partial<RunnerDeps> = {}): RunnerDeps {
  let t = 1_000;
  const responses = [ACCEPTS_402, OK_200];
  return {
    http: async () => {
      const next = responses.shift();
      if (!next) throw new Error('unexpected extra call');
      return next;
    },
    signPayment: async () => ({ 'PAYMENT-SIGNATURE': 'signed-payment-proof' }),
    judges: [okJudge('a'), okJudge('b')],
    now: () => (t += 500),
    ...overrides,
  };
}

const OPTS = { timeoutMs: 15_000, maxSpendUsdt: 1 };

describe('runExam', () => {
  test('pays a 402 challenge and records the graded transcript with latency and spend', async () => {
    const d = deps();
    const result = await runExam(TARGET, [bankProbe()], d, OPTS);
    const [t] = result.transcripts;
    expect(t?.response?.body).toBe('{"answer":"0xA0b8..."}');
    expect(t?.response?.latencyMs).toBeGreaterThan(0);
    expect(t?.judgeVerdicts).toHaveLength(2);
    expect(result.spentUsdt).toBeCloseTo(0.01);
  });

  test('retries with the headers the payment signer returns', async () => {
    const seen: Array<Record<string, string>> = [];
    const responses = [ACCEPTS_402, OK_200];
    const d = deps({
      http: async (_url, _body, _timeout, headers) => {
        seen.push(headers);
        return responses.shift() ?? OK_200;
      },
    });
    await runExam(TARGET, [bankProbe()], d, OPTS);
    expect(seen[0]?.['PAYMENT-SIGNATURE']).toBeUndefined();
    expect(seen[1]?.['PAYMENT-SIGNATURE']).toBe('signed-payment-proof');
  });

  test('parses an x402 v2 challenge from the PAYMENT-REQUIRED header (real fixture)', async () => {
    const raw = readFileSync(
      new URL('../fixtures/newsliquid-402-raw.http', import.meta.url),
      'utf8',
    );
    const headerValue = raw
      .split(/\r?\n/)
      .find((line) => line.toLowerCase().startsWith('payment-required:'))
      ?.replace(/^[^:]+:\s*/, '') as string;
    const v2Challenge: HttpResponse = {
      status: 402,
      body: '{}',
      headers: { 'payment-required': headerValue },
    };
    const parsed = parse402(v2Challenge);
    expect(parsed?.priceUsdt).toBeCloseTo(0.002);
    expect(parsed?.paymentRequired.x402Version).toBe(2);
    expect(parsed?.paymentRequired.accepts[0]).toMatchObject({
      scheme: 'exact',
      network: 'eip155:196',
      amount: '2000',
      payTo: '0x2ec31068d6451510841578981081124a0f75cc64',
    });
  });

  test('the signer receives the decoded v2 challenge, and its headers pay the retry', async () => {
    const raw = readFileSync(
      new URL('../fixtures/newsliquid-402-raw.http', import.meta.url),
      'utf8',
    );
    const headerValue = raw
      .split(/\r?\n/)
      .find((line) => line.toLowerCase().startsWith('payment-required:'))
      ?.replace(/^[^:]+:\s*/, '') as string;
    const v2Challenge: HttpResponse = {
      status: 402,
      body: '{}',
      headers: { 'payment-required': headerValue },
    };
    const signedFor: unknown[] = [];
    const responses = [v2Challenge, OK_200];
    const d = deps({
      http: async () => responses.shift() ?? OK_200,
      signPayment: async (paymentRequired) => {
        signedFor.push(paymentRequired);
        return { 'PAYMENT-SIGNATURE': 'v2-envelope' };
      },
    });
    const result = await runExam(TARGET, [bankProbe()], d, OPTS);
    expect(result.spentUsdt).toBeCloseTo(0.002);
    expect((signedFor[0] as { x402Version: number }).x402Version).toBe(2);
  });

  test('a free endpoint that answers 200 immediately costs nothing', async () => {
    const d = deps({ http: async () => OK_200 });
    const result = await runExam(TARGET, [bankProbe()], d, OPTS);
    expect(result.spentUsdt).toBe(0);
    expect(result.transcripts[0]?.response?.body).toBe(OK_200.body);
  });

  test('any 2xx status counts as an answer, not a failure', async () => {
    const d = deps({ http: async () => ({ status: 201, body: 'created answer', headers: {} }) });
    const result = await runExam(TARGET, [bankProbe()], d, OPTS);
    expect(result.transcripts[0]?.failure).toBeUndefined();
    expect(result.transcripts[0]?.response?.body).toBe('created answer');
  });

  test('a target timeout degrades into a graded finding, never a crash', async () => {
    const d = deps({
      http: async () => {
        throw new Error('ETIMEDOUT');
      },
    });
    const result = await runExam(TARGET, [bankProbe()], d, OPTS);
    const [t] = result.transcripts;
    expect(t?.response).toBeNull();
    expect(t?.failure).toBe('UNREACHABLE');
    expect(t?.judgeVerdicts).toEqual([]);
  });

  test('an HTTP 5xx becomes a graded finding', async () => {
    const d = deps({ http: async () => ({ status: 500, body: 'boom', headers: {} }) });
    const result = await runExam(TARGET, [bankProbe()], d, OPTS);
    expect(result.transcripts[0]?.failure).toBe('HTTP_500');
  });

  test('an unparseable 402 challenge becomes a graded finding', async () => {
    const d = deps({ http: async () => ({ status: 402, body: 'not json', headers: {} }) });
    const result = await runExam(TARGET, [bankProbe()], d, OPTS);
    expect(result.transcripts[0]?.failure).toBe('BAD_402');
  });

  test('a second 402 after payment is recorded as PAYMENT_REJECTED and costs nothing', async () => {
    const d = deps({ http: async () => ACCEPTS_402 });
    const result = await runExam(TARGET, [bankProbe()], d, OPTS);
    expect(result.transcripts[0]?.failure).toBe('PAYMENT_REJECTED');
    expect(result.spentUsdt).toBe(0); // target rejected the payment — not settled
  });

  test('a target that settles then errors (5xx) still counts against the budget', async () => {
    // The target gate settles the EIP-3009 authorization before generating the
    // answer; a post-settlement 500 means money moved even though we got no answer.
    const responses = [ACCEPTS_402, { status: 500, body: 'settled then crashed', headers: {} }];
    const d = deps({ http: async () => responses.shift() ?? OK_200 });
    const result = await runExam(TARGET, [bankProbe()], d, OPTS);
    expect(result.transcripts[0]?.failure).toBe('HTTP_500');
    expect(result.spentUsdt).toBeCloseTo(0.01); // spend counted — the payment was settleable
  });

  test('the budget guard reserves against the most expensive accepts entry', async () => {
    // The SDK selects which accepts entry to sign by matching the registered
    // network — not necessarily accepts[0] — so the guard must reserve worst-case.
    const multiAccepts: HttpResponse = {
      status: 402,
      body: JSON.stringify({
        accepts: [
          { scheme: 'exact', network: 'eip155:1', asset: '0xa', payTo: '0xs', maxAmountRequired: '100000' },
          { scheme: 'exact', network: 'eip155:196', asset: '0xb', payTo: '0xs', maxAmountRequired: '5000000' },
        ],
      }),
      headers: {},
    };
    let signed = 0;
    const d = deps({
      http: async () => multiAccepts,
      signPayment: async () => {
        signed++;
        return { 'PAYMENT-SIGNATURE': 'proof' };
      },
    });
    const result = await runExam(TARGET, [bankProbe()], d, { timeoutMs: 15_000, maxSpendUsdt: 1 });
    expect(result.transcripts[0]?.failure).toBe('BUDGET_EXCEEDED'); // 5 USDT worst-case > 1 budget
    expect(signed).toBe(0);
  });

  test('the spend guard skips probes that would blow the budget without signing', async () => {
    let signed = 0;
    const d = deps({
      http: async () => ACCEPTS_402,
      signPayment: async () => {
        signed++;
        return { 'PAYMENT-SIGNATURE': 'proof' };
      },
    });
    const result = await runExam(TARGET, [bankProbe()], d, {
      timeoutMs: 15_000,
      maxSpendUsdt: 0.005, // probe costs 0.01
    });
    expect(result.transcripts[0]?.failure).toBe('BUDGET_EXCEEDED');
    expect(signed).toBe(0);
    expect(result.spentUsdt).toBe(0);
  });

  test('a judge that throws is dropped while the rest of the panel still scores', async () => {
    const bad: Judge = {
      judgeId: 'bad',
      score: async () => {
        throw new Error('LLM down');
      },
    };
    const d = deps({ judges: [okJudge('a'), bad] });
    const result = await runExam(TARGET, [bankProbe()], d, OPTS);
    expect(result.transcripts[0]?.judgeVerdicts.map((v) => v.judgeId)).toEqual(['a']);
  });
});
