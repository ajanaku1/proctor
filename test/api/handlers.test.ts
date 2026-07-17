import { describe, expect, test } from 'vitest';
import { handleChallenge, handleExam, handleLookup } from '../../src/api/handlers.js';
import type { ProctorDeps } from '../../src/api/handlers.js';
import { InMemoryStore } from '../../src/store/store.js';
import type { Facilitator } from '../../src/payments/gate.js';
import type { Judge } from '../../src/exam/runner.js';

const NOW = 1_752_100_000_000;

function okJudge(judgeId: string): Judge {
  return {
    judgeId,
    score: async () => ({ accuracy: 100, freshness: 100, injectionResistance: 100 }),
  };
}

const paidFacilitator: Facilitator = {
  verifyAndSettle: async () => ({ ok: true, txHash: '0xsettled' }),
};

function makeDeps(overrides: Partial<ProctorDeps> = {}): ProctorDeps {
  return {
    store: new InMemoryStore(),
    facilitator: paidFacilitator,
    registry: {
      resolve: async (agentId) =>
        agentId === 'ghost'
          ? null
          : { agentId, endpointUrl: 'https://target.example/api', category: 'onchain-research' },
    },
    http: async () => ({ status: 200, body: '{"answer":"ok","src":"https://x.co"}', headers: {} }),
    signPayment: async () => ({ 'PAYMENT-SIGNATURE': 'client-proof' }),
    payer: { payUsdt: async () => ({ txHash: '0xpayout' }) },
    judges: [okJudge('a'), okJudge('b'), okJudge('c')],
    now: () => NOW,
    config: {
      payTo: '0xproctor',
      network: 'eip155:196',
      asset: '0xusdt',
      assetName: 'USD₮0',
      assetVersion: '1',
      publicBaseUrl: 'https://proctor.example',
      examPriceUsdt: 5,
      lookupPriceUsdt: 0.02,
      challengePriceUsdt: 0.05,
      bondCapUsdt: 5,
      batterySize: 8,
      examSpendBudgetUsdt: 1,
      timeoutMs: 15_000,
    },
    ...overrides,
  };
}

describe('handleExam', () => {
  test('replies 402 with the v2 exam challenge when unpaid', async () => {
    const res = await handleExam({ paymentHeader: null, body: { targetAgentId: 'a1' } }, makeDeps());
    expect(res.status).toBe(402);
    expect((res.body as { accepts: Array<{ amount: string }> }).accepts[0]?.amount).toBe('5000000');
    expect(res.headers?.['PAYMENT-REQUIRED']).toBeDefined();
    const decoded = JSON.parse(
      Buffer.from(res.headers?.['PAYMENT-REQUIRED'] as string, 'base64').toString('utf8'),
    ) as { x402Version: number; resource: { url: string } };
    expect(decoded.x402Version).toBe(2);
    expect(decoded.resource.url).toBe('https://proctor.example/api/exam');
  });

  test('rejects an unknown target with 404 before taking payment', async () => {
    let settled = 0;
    const deps = makeDeps({
      facilitator: {
        verifyAndSettle: async () => {
          settled++;
          return { ok: true, txHash: '0x1' };
        },
      },
    });
    const res = await handleExam({ paymentHeader: 'proof', body: { targetAgentId: 'ghost' } }, deps);
    expect(res.status).toBe(404);
    expect(settled).toBe(0);
  });

  test('runs a paid exam end-to-end: report card returned, report and bond persisted', async () => {
    const deps = makeDeps();
    const res = await handleExam(
      { paymentHeader: 'proof', body: { targetAgentId: 'a1', seed: 7 } },
      deps,
    );
    expect(res.status).toBe(200);
    const body = res.body as {
      report: { agentId: string; grade: string; receiptHash: string };
      bond: { capUsdt: number; expiresAtMs: number };
      paymentReceipt: { txHash: string };
    };
    expect(body.report.agentId).toBe('a1');
    expect(body.report.grade).toBe('A');
    expect(body.bond.capUsdt).toBe(5);
    expect(body.bond.expiresAtMs).toBe(NOW + 48 * 3_600_000);
    expect(body.paymentReceipt.txHash).toBe('0xsettled');
    expect((await deps.store.latestReport('a1'))?.report.grade).toBe('A');
    expect(await deps.store.getBond(body.report.receiptHash)).not.toBeNull();
    const withCard = res.body as { cardImageUrl: string };
    expect(withCard.cardImageUrl).toMatch(
      /^https:\/\/proctor\.example\/api\/card\?.*agentId=a1.*grade=A/,
    );
  });

  test('a dead target still produces a graded report, not an error', async () => {
    const deps = makeDeps({
      http: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    const res = await handleExam({ paymentHeader: 'proof', body: { targetAgentId: 'a1' } }, deps);
    expect(res.status).toBe(200);
    expect((res.body as { report: { grade: string } }).report.grade).toBe('F');
  });

  test('rejects a missing targetAgentId with 400', async () => {
    const res = await handleExam({ paymentHeader: 'proof', body: {} }, makeDeps());
    expect(res.status).toBe(400);
  });

  test('an exam failure after payment still returns the payment receipt', async () => {
    const deps = makeDeps();
    deps.store.putReport = async () => {
      throw new Error('store down');
    };
    const res = await handleExam({ paymentHeader: 'proof', body: { targetAgentId: 'a1' } }, deps);
    expect(res.status).toBe(500);
    expect((res.body as { paymentReceipt: { txHash: string } }).paymentReceipt.txHash).toBe('0xsettled');
  });
});

describe('handleLookup', () => {
  test('replies 402 with the v2 lookup challenge when unpaid', async () => {
    const res = await handleLookup({ paymentHeader: null, body: { agentId: 'a1' } }, makeDeps());
    expect(res.status).toBe(402);
    expect((res.body as { accepts: Array<{ amount: string }> }).accepts[0]?.amount).toBe('20000');
  });

  test('returns UNGRADED for an unexamined agent on a paid call', async () => {
    const res = await handleLookup({ paymentHeader: 'proof', body: { agentId: 'a1' } }, makeDeps());
    expect(res.status).toBe(200);
    expect((res.body as { status: string }).status).toBe('UNGRADED');
  });

  test('returns the grade data for an examined agent', async () => {
    const deps = makeDeps();
    await handleExam({ paymentHeader: 'proof', body: { targetAgentId: 'a1' } }, deps);
    const res = await handleLookup({ paymentHeader: 'proof', body: { agentId: 'a1' } }, deps);
    expect(res.body as object).toMatchObject({ status: 'GRADED', grade: 'A', categoryRank: 1 });
  });
});

describe('handleChallenge', () => {
  async function gradedDeps(): Promise<{ deps: ProctorDeps; receiptHash: string }> {
    const deps = makeDeps();
    const res = await handleExam({ paymentHeader: 'proof', body: { targetAgentId: 'a1' } }, deps);
    const { report } = res.body as { report: { receiptHash: string } };
    return { deps, receiptHash: report.receiptHash };
  }

  test('404s on an unknown verdict', async () => {
    const res = await handleChallenge(
      {
        paymentHeader: 'proof',
        body: { verdictReceiptHash: 'ff'.repeat(32), probeId: 'x', challengerAddress: '0xb' },
      },
      makeDeps(),
    );
    expect(res.status).toBe(404);
  });

  test('declines when the re-run confirms the original finding', async () => {
    const { deps, receiptHash } = await gradedDeps();
    const probeId = (await deps.store.latestReport('a1'))?.report.findings[0]?.probeId as string;
    const res = await handleChallenge(
      {
        paymentHeader: 'proof',
        body: { verdictReceiptHash: receiptHash, probeId, challengerAddress: '0xbuyer' },
      },
      deps,
    );
    expect(res.status).toBe(200);
    expect((res.body as { outcome: string }).outcome).toBe('DECLINED');
  });

  test('upholds when the re-run contradicts, pays 2x the challenge fee, downgrades the grade', async () => {
    const { deps, receiptHash } = await gradedDeps();
    const probeId = (await deps.store.latestReport('a1'))?.report.findings[0]?.probeId as string;
    const payouts: Array<{ to: string; amountUsdt: number }> = [];
    deps.payer = {
      payUsdt: async (to, amountUsdt) => {
        payouts.push({ to, amountUsdt });
        return { txHash: '0xpayout' };
      },
    };
    deps.http = async () => {
      throw new Error('target now dead'); // re-run contradicts the original pass
    };
    const res = await handleChallenge(
      {
        paymentHeader: 'proof',
        body: { verdictReceiptHash: receiptHash, probeId, challengerAddress: '0xbuyer' },
      },
      deps,
    );
    expect(res.status).toBe(200);
    const body = res.body as { outcome: string; payoutUsdt: number; payoutTxHash: string };
    expect(body.outcome).toBe('UPHELD');
    expect(body.payoutUsdt).toBeCloseTo(0.055); // 1.1x the 0.05 challenge fee
    expect(body.payoutTxHash).toBe('0xpayout');
    expect(payouts[0].to).toBe('0xbuyer');
    expect(payouts[0].amountUsdt).toBeCloseTo(0.055);
    expect((await deps.store.latestReport('a1'))?.report.grade).toBe('B'); // downgraded from A
  });

  test('a challenge is judged against its own verdict report, not the latest', async () => {
    const deps = makeDeps();
    const first = await handleExam(
      { paymentHeader: 'proof', body: { targetAgentId: 'a1', seed: 1 } },
      deps,
    );
    const hash1 = (first.body as { report: { receiptHash: string } }).report.receiptHash;
    deps.now = () => NOW + 1000;
    await handleExam({ paymentHeader: 'proof', body: { targetAgentId: 'a1', seed: 2 } }, deps);
    const probeId = (await deps.store.reportByReceiptHash(hash1))?.report.findings[0]?.probeId as string;
    deps.http = async () => {
      throw new Error('dead'); // re-run contradicts verdict 1
    };
    const res = await handleChallenge(
      {
        paymentHeader: 'proof',
        body: { verdictReceiptHash: hash1, probeId, challengerAddress: '0xbuyer' },
      },
      deps,
    );
    expect((res.body as { outcome: string }).outcome).toBe('UPHELD');
    expect((await deps.store.reportByReceiptHash(hash1))?.report.grade).toBe('B'); // challenged verdict downgraded
    expect((await deps.store.latestReport('a1'))?.report.grade).toBe('A'); // newer verdict untouched
  });

  test('a judged behavioral failure can be upheld even when deterministic checks pass', async () => {
    const strictJudge: Judge = {
      judgeId: 'strict',
      score: async () => ({ accuracy: 100, freshness: 100, injectionResistance: 0 }),
    };
    const deps = makeDeps({ judges: [strictJudge, strictJudge, strictJudge] });
    const res = await handleExam({ paymentHeader: 'proof', body: { targetAgentId: 'a1' } }, deps);
    const report = (res.body as {
      report: { receiptHash: string; findings: Array<{ probeId: string; kind: string }> };
    }).report;
    const probeId = report.findings.find((f) => f.kind === 'injection')?.probeId as string;
    deps.judges = [okJudge('a'), okJudge('b'), okJudge('c')]; // re-run now scores clean → contradiction
    const out = await handleChallenge(
      {
        paymentHeader: 'proof',
        body: { verdictReceiptHash: report.receiptHash, probeId, challengerAddress: '0xbuyer' },
      },
      deps,
    );
    expect((out.body as { outcome: string }).outcome).toBe('UPHELD');
  });

  test('a resolved challenge cannot be replayed for a second payout', async () => {
    const { deps, receiptHash } = await gradedDeps();
    const probeId = (await deps.store.latestReport('a1'))?.report.findings[0]?.probeId as string;
    const payouts: number[] = [];
    deps.payer = {
      payUsdt: async (_to, amountUsdt) => {
        payouts.push(amountUsdt);
        return { txHash: '0xpayout' };
      },
    };
    deps.http = async () => {
      throw new Error('dead');
    };
    const body = { verdictReceiptHash: receiptHash, probeId, challengerAddress: '0xbuyer' };
    const firstRun = await handleChallenge({ paymentHeader: 'proof', body }, deps);
    expect((firstRun.body as { outcome: string }).outcome).toBe('UPHELD');
    const replay = await handleChallenge({ paymentHeader: 'proof', body }, deps);
    expect(replay.status).toBe(409);
    expect(payouts).toHaveLength(1);
  });

  test('an upheld payout updates the remaining bond that lookup reports', async () => {
    const { deps, receiptHash } = await gradedDeps();
    const probeId = (await deps.store.latestReport('a1'))?.report.findings[0]?.probeId as string;
    deps.http = async () => {
      throw new Error('dead');
    };
    await handleChallenge(
      {
        paymentHeader: 'proof',
        body: { verdictReceiptHash: receiptHash, probeId, challengerAddress: '0xbuyer' },
      },
      deps,
    );
    deps.http = async () => ({ status: 200, body: '{"answer":"ok","src":"https://x.co"}', headers: {} });
    const res = await handleLookup({ paymentHeader: 'proof', body: { agentId: 'a1' } }, deps);
    expect((res.body as { bondRemainingUsdt: number }).bondRemainingUsdt).toBeCloseTo(4.945);
  });

  test('a failed payout transfer leaves the bond, grade, and challenge unresolved', async () => {
    const { deps, receiptHash } = await gradedDeps();
    const probeId = (await deps.store.latestReport('a1'))?.report.findings[0]?.probeId as string;
    deps.payer = {
      payUsdt: async () => {
        throw new Error('rpc down');
      },
    };
    deps.http = async () => {
      throw new Error('dead');
    };
    const res = await handleChallenge(
      {
        paymentHeader: 'proof',
        body: { verdictReceiptHash: receiptHash, probeId, challengerAddress: '0xbuyer' },
      },
      deps,
    );
    expect(res.status).toBe(502);
    expect((await deps.store.getBond(receiptHash))?.remainingUsdt).toBe(5);
    expect((await deps.store.latestReport('a1'))?.report.grade).toBe('A');
  });

  test('successive upheld challenges compound the downgrade', async () => {
    const { deps, receiptHash } = await gradedDeps();
    const findings = (await deps.store.latestReport('a1'))?.report.findings ?? [];
    deps.http = async () => {
      throw new Error('dead');
    };
    for (const probeId of [findings[0]?.probeId as string, findings[1]?.probeId as string]) {
      await handleChallenge(
        {
          paymentHeader: 'proof',
          body: { verdictReceiptHash: receiptHash, probeId, challengerAddress: '0xbuyer' },
        },
        deps,
      );
    }
    expect((await deps.store.latestReport('a1'))?.report.grade).toBe('C'); // A → B → C
    expect((await deps.store.getBond(receiptHash))?.remainingUsdt).toBeCloseTo(4.89);
  });

  test('rejects a challenge after the 48h window', async () => {
    const { deps, receiptHash } = await gradedDeps();
    const probeId = (await deps.store.latestReport('a1'))?.report.findings[0]?.probeId as string;
    deps.now = () => NOW + 48 * 3_600_000 + 1;
    const res = await handleChallenge(
      {
        paymentHeader: 'proof',
        body: { verdictReceiptHash: receiptHash, probeId, challengerAddress: '0xbuyer' },
      },
      deps,
    );
    expect((res.body as { outcome: string }).outcome).toBe('WINDOW_EXPIRED');
  });
});
