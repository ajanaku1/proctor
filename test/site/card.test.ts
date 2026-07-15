import { describe, expect, test } from 'vitest';
import { cardImageUrl, parseCardQuery, renderCardSvg } from '../../src/site/card.js';

const SAMPLE = {
  agentId: 'newsliquid-oracle',
  category: 'onchain-research',
  grade: 'A' as const,
  overall: 94.5,
  bondUsdt: 10,
  receiptHash: '0xabc123def4567890',
  issuedAtMs: 1_752_100_000_000,
};

describe('renderCardSvg', () => {
  test('emits SVG with grade, score, and agent name', () => {
    const svg = renderCardSvg(SAMPLE);
    expect(svg).toContain('<svg');
    expect(svg).toContain('>A<');
    expect(svg).toContain('94.5');
    expect(svg).toContain('Newsliquid Oracle');
    expect(svg).toContain('10.00 USDT');
    expect(svg).toContain('PROCTOR');
  });

  test('escapes XML-hostile agent ids', () => {
    const svg = renderCardSvg({ ...SAMPLE, agentId: 'evil<script>&' });
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;');
    expect(svg).toContain('&amp;');
  });
});

describe('cardImageUrl + parseCardQuery', () => {
  test('round-trips fields through a shareable URL', () => {
    const url = cardImageUrl('https://proctor.example/', SAMPLE);
    expect(url).toMatch(/^https:\/\/proctor\.example\/api\/card\?/);
    const parsed = parseCardQuery(new URL(url).searchParams);
    expect(parsed).toEqual({
      agentId: SAMPLE.agentId,
      category: SAMPLE.category,
      grade: SAMPLE.grade,
      overall: SAMPLE.overall,
      bondUsdt: SAMPLE.bondUsdt,
      receiptHash: SAMPLE.receiptHash,
      issuedAtMs: SAMPLE.issuedAtMs,
    });
  });

  test('rejects incomplete query params', () => {
    expect(parseCardQuery(new URLSearchParams('grade=A'))).toBeNull();
  });
});
