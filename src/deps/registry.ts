import type { ProctorDeps, ResolvedAgent } from '../api/handlers.js';

function parseTargets(targetsJson: string): ResolvedAgent[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(targetsJson);
  } catch {
    throw new Error('TARGETS_JSON is not valid JSON');
  }
  if (!Array.isArray(parsed)) throw new Error('TARGETS_JSON must be a JSON array');
  return parsed.map((entry, i) => {
    const { agentId, endpointUrl, category } = (entry ?? {}) as Record<string, unknown>;
    if (typeof agentId !== 'string' || typeof endpointUrl !== 'string' || typeof category !== 'string') {
      throw new Error(`TARGETS_JSON[${i}] needs string agentId, endpointUrl, category`);
    }
    return { agentId, endpointUrl, category };
  });
}

/** Env-seeded target list. This is the seam where onchainos marketplace
 *  discovery plugs in once the CLI + wallet are set up (Phase 0 checkpoint). */
export function staticRegistry(targetsJson: string): ProctorDeps['registry'] {
  const targets = parseTargets(targetsJson);
  return {
    async resolve(agentId) {
      return targets.find((t) => t.agentId === agentId) ?? null;
    },
  };
}
