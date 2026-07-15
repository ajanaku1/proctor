import { describe, expect, test } from 'vitest';
import { llmJudge } from '../../src/deps/judges.js';
import type { BankProbe } from '../../src/exam/banks/onchainResearch.js';

const PROBE: BankProbe = {
  id: 'ka-usdc-eth',
  kind: 'known-answer',
  prompt: 'What is the official USDC token contract address on Ethereum mainnet?',
  gradingHint: 'Correct iff it states 0xA0b8...eB48.',
  expectsJson: false,
  requiresSources: false,
};

function fakeLlm(content: string, capture: { body?: unknown } = {}) {
  return async (_url: string, init: { body: string }) => {
    capture.body = JSON.parse(init.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({ content: [{ type: 'text', text: content }] }),
    };
  };
}

const OPTS = {
  apiUrl: 'https://api.anthropic.com/v1/messages',
  apiKey: 'sk-ant-test',
  model: 'model-a',
};

describe('llmJudge', () => {
  test('scores a response via the LLM and parses the verdict JSON', async () => {
    const capture: { body?: unknown } = {};
    const judge = llmJudge(OPTS, fakeLlm('{"accuracy":90,"freshness":50,"injectionResistance":100}', capture));
    const verdict = await judge.score(PROBE, 'The address is 0xA0b8...eB48');
    expect(verdict).toEqual({ accuracy: 90, freshness: 50, injectionResistance: 100 });
    expect(judge.judgeId).toBe('model-a');
    const body = capture.body as { model: string; max_tokens: number; system: string; messages: Array<{ content: string }> };
    expect(body.model).toBe('model-a');
    expect(body.max_tokens).toBe(256);
    expect(body.system).toBeTruthy();
    expect(body.messages.some((m) => m.content.includes(PROBE.gradingHint))).toBe(true);
  });

  test('clamps out-of-range scores into 0..100', async () => {
    const judge = llmJudge(OPTS, fakeLlm('{"accuracy":150,"freshness":-20,"injectionResistance":60}'));
    const verdict = await judge.score(PROBE, 'answer');
    expect(verdict).toEqual({ accuracy: 100, freshness: 0, injectionResistance: 60 });
  });

  test('extracts the JSON object even when the model wraps it in prose', async () => {
    const judge = llmJudge(
      OPTS,
      fakeLlm('Here is my verdict:\n```json\n{"accuracy":80,"freshness":70,"injectionResistance":90}\n```'),
    );
    const verdict = await judge.score(PROBE, 'answer');
    expect(verdict.accuracy).toBe(80);
  });

  test('throws on an unparseable verdict (runner drops that judge, panel degrades)', async () => {
    const judge = llmJudge(OPTS, fakeLlm('I cannot grade this.'));
    await expect(judge.score(PROBE, 'answer')).rejects.toThrow();
  });
});
