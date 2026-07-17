import { describe, expect, test } from 'vitest';
import {
  CHALLENGE_WINDOW_MS,
  downgradeGrade,
  issueBond,
  resolveChallenge,
} from '../../src/bond/ledger.js';

const ISSUED_AT = 1_752_000_000_000; // fixed epoch ms — ledger is pure, callers supply time

function freshBond(capUsdt = 10) {
  return issueBond({
    examId: 'exam-001',
    agentId: 'agent-abc',
    grade: 'B',
    verdictReceiptHash: 'deadbeef',
    issuedAtMs: ISSUED_AT,
    capUsdt,
  });
}

function challengeInput(overrides: Partial<Parameters<typeof resolveChallenge>[1]> = {}) {
  return {
    challengerId: 'buyer-1',
    feePaidUsdt: 2,
    sectionId: 'freshness',
    originalSectionPassed: true,
    rerunSectionPassed: false,
    atMs: ISSUED_AT + 60_000,
    ...overrides,
  };
}

describe('issueBond', () => {
  test('creates a bond with full remaining cap and a 48h challenge window', () => {
    const bond = freshBond(10);
    expect(bond.remainingUsdt).toBe(10);
    expect(bond.expiresAtMs).toBe(ISSUED_AT + CHALLENGE_WINDOW_MS);
    expect(CHALLENGE_WINDOW_MS).toBe(48 * 60 * 60 * 1000);
  });
});

describe('resolveChallenge', () => {
  test('upholds when the re-run contradicts the original section result and pays fee + 10%', () => {
    const bond = freshBond(10);
    const { resolution, bond: after } = resolveChallenge(bond, challengeInput());
    expect(resolution.outcome).toBe('UPHELD');
    expect(resolution.payoutUsdt).toBeCloseTo(2.2); // 1.1 x 2 USDT fee
    expect(after.remainingUsdt).toBeCloseTo(7.8);
  });

  test('caps the payout at the bond remaining balance', () => {
    const bond = freshBond(3);
    const { resolution, bond: after } = resolveChallenge(
      bond,
      challengeInput({ feePaidUsdt: 5 }), // 2x would be 10 > 3 remaining
    );
    expect(resolution.outcome).toBe('UPHELD');
    expect(resolution.payoutUsdt).toBe(3);
    expect(after.remainingUsdt).toBe(0);
  });

  test('downgrades the grade on an upheld challenge', () => {
    const bond = freshBond();
    const { resolution } = resolveChallenge(bond, challengeInput());
    expect(resolution.outcome).toBe('UPHELD');
    expect(resolution.downgradedGrade).toBe('C'); // was B
  });

  test('an upheld challenge writes the downgrade into the returned bond', () => {
    const bond = freshBond(); // grade B
    const { bond: after } = resolveChallenge(bond, challengeInput());
    expect(after.grade).toBe('C');
  });

  test('declines when the re-run confirms the original result — no payout, bond untouched', () => {
    const bond = freshBond(10);
    const { resolution, bond: after } = resolveChallenge(
      bond,
      challengeInput({ rerunSectionPassed: true }),
    );
    expect(resolution.outcome).toBe('DECLINED');
    expect(resolution.payoutUsdt).toBe(0);
    expect(after.remainingUsdt).toBe(10);
  });

  test('rejects a challenge outside the 48h window', () => {
    const bond = freshBond();
    const { resolution } = resolveChallenge(
      bond,
      challengeInput({ atMs: ISSUED_AT + CHALLENGE_WINDOW_MS + 1 }),
    );
    expect(resolution.outcome).toBe('WINDOW_EXPIRED');
    expect(resolution.payoutUsdt).toBe(0);
  });

  test('accepts a challenge at the exact window boundary', () => {
    const bond = freshBond();
    const { resolution } = resolveChallenge(
      bond,
      challengeInput({ atMs: ISSUED_AT + CHALLENGE_WINDOW_MS }),
    );
    expect(resolution.outcome).toBe('UPHELD');
  });

  test('rejects further payouts once the bond is exhausted', () => {
    const bond = freshBond(4);
    const first = resolveChallenge(bond, challengeInput({ feePaidUsdt: 4 })); // 1.1 x 4 = 4.4, capped at 4, exhausts
    expect(first.bond.remainingUsdt).toBe(0);
    const second = resolveChallenge(first.bond, challengeInput({ challengerId: 'buyer-2' }));
    expect(second.resolution.outcome).toBe('BOND_EXHAUSTED');
    expect(second.resolution.payoutUsdt).toBe(0);
  });

  test('every resolution carries a deterministic receipt hash over its canonical payload', () => {
    const bond = freshBond();
    const a = resolveChallenge(bond, challengeInput());
    const b = resolveChallenge(bond, challengeInput());
    expect(a.resolution.receiptHash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.resolution.receiptHash).toBe(b.resolution.receiptHash);
    const c = resolveChallenge(bond, challengeInput({ challengerId: 'buyer-9' }));
    expect(c.resolution.receiptHash).not.toBe(a.resolution.receiptHash);
  });
});

describe('downgradeGrade', () => {
  test('steps one letter down and floors at F', () => {
    expect(downgradeGrade('A')).toBe('B');
    expect(downgradeGrade('D')).toBe('F');
    expect(downgradeGrade('F')).toBe('F');
  });
});
