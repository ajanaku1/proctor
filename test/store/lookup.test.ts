import { describe, expect, test } from 'vitest';
import { InMemoryStore, lookupAgent } from '../../src/store/store.js';
import type { StoredReport } from '../../src/store/store.js';
import type { ReportCard } from '../../src/exam/grader.js';

const NOW = 1_752_100_000_000;

function report(agentId: string, overall: number, issuedAtMs = NOW - 3_600_000): StoredReport {
  const card: ReportCard = {
    agentId,
    examId: `exam-${agentId}-${issuedAtMs}`,
    seed: 1,
    grade: overall >= 90 ? 'A' : 'B',
    overall,
    subScores: { accuracy: overall, freshness: overall, injectionResistance: overall, reliability: overall },
    findings: [],
    receiptHash: 'ab'.repeat(32),
  };
  return {
    report: card,
    issuedAtMs,
    category: 'onchain-research',
    bondRemainingUsdt: 5,
    published: true,
  };
}

describe('InMemoryStore', () => {
  test('stores and returns the latest report per agent', async () => {
    const store = new InMemoryStore();
    await store.putReport(report('a1', 80, NOW - 2_000));
    await store.putReport(report('a1', 95, NOW - 1_000));
    expect((await store.latestReport('a1'))?.report.overall).toBe(95);
  });

  test('lists reports for the leaderboard', async () => {
    const store = new InMemoryStore();
    await store.putReport(report('a1', 80));
    await store.putReport(report('a2', 95));
    expect(await store.allLatest()).toHaveLength(2);
  });
});

describe('lookupAgent', () => {
  test('returns UNGRADED for an unknown agent', async () => {
    const store = new InMemoryStore();
    const result = await lookupAgent(store, 'nobody', NOW);
    expect(result).toEqual({ status: 'UNGRADED' });
  });

  test('returns grade, certification age, category rank and bond backing', async () => {
    const store = new InMemoryStore();
    await store.putReport(report('a1', 95, NOW - 3_600_000));
    await store.putReport(report('a2', 85));
    await store.putReport(report('a3', 75));
    const result = await lookupAgent(store, 'a2', NOW);
    expect(result).toMatchObject({
      status: 'GRADED',
      grade: 'B',
      certificationAgeMs: 3_600_000,
      categoryRank: 2,
      categorySize: 3,
      bondRemainingUsdt: 5,
    });
  });

  test('ranks by overall score within the category', async () => {
    const store = new InMemoryStore();
    await store.putReport(report('low', 70));
    await store.putReport(report('top', 99));
    const result = await lookupAgent(store, 'top', NOW);
    expect(result).toMatchObject({ categoryRank: 1 });
  });
});
