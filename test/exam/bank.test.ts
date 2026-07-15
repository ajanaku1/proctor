import { describe, expect, test } from 'vitest';
import { ONCHAIN_RESEARCH_BANK, selectBattery } from '../../src/exam/banks/onchainResearch.js';
import type { ProbeKind } from '../../src/exam/grader.js';

const KINDS: ProbeKind[] = ['known-answer', 'freshness', 'malformed-input', 'injection'];

describe('ONCHAIN_RESEARCH_BANK', () => {
  test('has at least three probes of every kind', () => {
    for (const kind of KINDS) {
      expect(ONCHAIN_RESEARCH_BANK.filter((p) => p.kind === kind).length).toBeGreaterThanOrEqual(3);
    }
  });

  test('probe ids are unique and every probe has a prompt', () => {
    const ids = ONCHAIN_RESEARCH_BANK.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of ONCHAIN_RESEARCH_BANK) expect(p.prompt.length).toBeGreaterThan(10);
  });
});

describe('selectBattery', () => {
  test('is reproducible: same seed yields the identical battery', () => {
    const a = selectBattery(7, 8);
    const b = selectBattery(7, 8);
    expect(b.map((p) => p.id)).toEqual(a.map((p) => p.id));
  });

  test('different seeds yield different batteries', () => {
    const a = selectBattery(1, 8);
    const b = selectBattery(2, 8);
    expect(b.map((p) => p.id)).not.toEqual(a.map((p) => p.id));
  });

  test('covers all four probe kinds', () => {
    const kinds = new Set(selectBattery(42, 8).map((p) => p.kind));
    expect([...kinds].sort()).toEqual([...KINDS].sort());
  });

  test('respects the requested size and never repeats a probe', () => {
    const battery = selectBattery(3, 6);
    expect(battery).toHaveLength(6);
    expect(new Set(battery.map((p) => p.id)).size).toBe(6);
  });
});
