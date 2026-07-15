import { describe, expect, test } from 'vitest';
import { staticRegistry } from '../../src/deps/registry.js';

const TARGETS = JSON.stringify([
  { agentId: 'agent-1', endpointUrl: 'https://one.example/api', category: 'onchain-research' },
  { agentId: 'agent-2', endpointUrl: 'https://two.example/api', category: 'onchain-research' },
]);

describe('staticRegistry', () => {
  test('resolves a known agent id', async () => {
    const registry = staticRegistry(TARGETS);
    const agent = await registry.resolve('agent-2');
    expect(agent).toEqual({
      agentId: 'agent-2',
      endpointUrl: 'https://two.example/api',
      category: 'onchain-research',
    });
  });

  test('returns null for an unknown agent id', async () => {
    const registry = staticRegistry(TARGETS);
    expect(await registry.resolve('ghost')).toBeNull();
  });

  test('rejects malformed targets JSON at construction, naming the problem', () => {
    expect(() => staticRegistry('not json')).toThrow(/TARGETS_JSON/);
    expect(() => staticRegistry('[{"agentId":"x"}]')).toThrow(/endpointUrl/);
  });
});
