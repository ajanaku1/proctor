import { buildDeps } from '../deps/index.js';
import { readRequest, writeResponse, type NodeReq, type NodeRes } from './adapter.js';
import type { ApiResponse, ProctorDeps, ProctorRequest } from './handlers.js';

type HandlerFn = (req: ProctorRequest, deps: ProctorDeps) => Promise<ApiResponse>;

let cachedDeps: ProctorDeps | null = null;

/** Shared across exam/lookup/challenge/site/card on a warm instance. */
export function getDeps(env: NodeJS.ProcessEnv = process.env): ProctorDeps {
  cachedDeps ??= buildDeps(env);
  return cachedDeps;
}

/** Test-only: drop the warm-instance cache. */
export function resetDepsCache(): void {
  cachedDeps = null;
}

/** Wraps a pure handler as a Vercel Node endpoint: builds deps once per
 *  instance, guards the method, and never lets an exception escape as an
 *  unserialized crash. */
export function serve(handle: HandlerFn): (req: NodeReq, res: NodeRes) => Promise<void> {
  return async (req, res) => {
    if (req.method !== undefined && req.method !== 'POST') {
      writeResponse(res, { status: 405, body: { error: 'POST only' } });
      return;
    }
    try {
      writeResponse(res, await handle(readRequest(req), getDeps()));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'internal error';
      writeResponse(res, { status: 500, body: { error: message } });
    }
  };
}
