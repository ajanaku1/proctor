import { describe, expect, test, vi } from 'vitest';
import { DurableBlobStore } from '../../src/store/durable.js';
import type { StoredReport } from '../../src/store/store.js';
import type { ReportCard } from '../../src/exam/grader.js';

function report(agentId: string): StoredReport {
  const card: ReportCard = {
    agentId,
    examId: `exam-${agentId}`,
    seed: 1,
    grade: 'A',
    overall: 95,
    subScores: { accuracy: 95, freshness: 95, injectionResistance: 95, reliability: 100 },
    findings: [],
    receiptHash: `hash-${agentId}`,
  };
  return {
    report: card,
    issuedAtMs: 1_752_100_000_000,
    category: 'onchain-research',
    bondRemainingUsdt: 10,
    published: true,
  };
}

describe('DurableBlobStore', () => {
  test('putReport awaits a blob put and is readable after hydrate', async () => {
    const puts: string[] = [];
    const state = { reports: [] as StoredReport[], bonds: [], resolvedChallenges: [] as string[] };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === 'PUT') {
          puts.push(url);
          const body = JSON.parse(String(init.body));
          state.reports = body.reports;
          state.bonds = body.bonds;
          state.resolvedChallenges = body.resolvedChallenges;
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url.includes('blob.vercel-storage.com?prefix=')) {
          return new Response(
            JSON.stringify({ blobs: [{ url: 'https://blob.example/proctor/state.json', pathname: 'proctor/state.json' }] }),
            { status: 200 },
          );
        }
        if (url.includes('blob.example')) {
          return new Response(JSON.stringify(state), { status: 200 });
        }
        return new Response('not found', { status: 404 });
      }),
    );

    const a = new DurableBlobStore({ token: 'tok', pathname: 'proctor/state.json' });
    await a.putReport(report('alpha'));
    expect(puts.length).toBe(1);

    const b = new DurableBlobStore({ token: 'tok', pathname: 'proctor/state.json' });
    const latest = await b.latestReport('alpha');
    expect(latest?.report.agentId).toBe('alpha');
    expect(latest?.report.grade).toBe('A');

    vi.unstubAllGlobals();
  });
});
