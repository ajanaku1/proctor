import type { ProctorDeps } from '../api/handlers.js';
import { loadConfig, type ServiceConfig } from '../config.js';
import { openStore } from '../store/durable.js';
import { okxFacilitator, okxFacilitatorClient } from './facilitator.js';
import { llmJudge } from './judges.js';
import { staticRegistry } from './registry.js';
import { localSignPayment, usdtPayer, type PayerConfig } from './targetPayer.js';

/** POSTs a probe to a target agent's A2MCP endpoint. Sends the prompt as a
 *  plain-text body until more A2MCP transcripts pin down per-service schemas. */
function targetHttp(): ProctorDeps['http'] {
  return async (url, body, timeoutMs, headers) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain', ...headers },
        body,
        signal: controller.signal,
      });
      return {
        status: res.status,
        body: await res.text(),
        headers: Object.fromEntries(res.headers.entries()),
      };
    } finally {
      clearTimeout(timer);
    }
  };
}

function paying(config: ServiceConfig): Pick<ProctorDeps, 'signPayment' | 'payer'> {
  if (config.evmPrivateKey === null) {
    return {
      signPayment: async () => {
        throw new Error('EVM_PRIVATE_KEY not configured — cannot pay exam targets');
      },
      payer: {
        payUsdt: async () => {
          throw new Error('EVM_PRIVATE_KEY not configured — cannot pay challenge payouts');
        },
      },
    };
  }
  const payerConfig: PayerConfig = {
    privateKey: config.evmPrivateKey,
    network: config.handler.network,
    rpcUrl: config.rpcUrl,
    usdtAddress: config.handler.asset,
  };
  return { signPayment: localSignPayment(payerConfig), payer: usdtPayer(payerConfig) };
}

export function buildDeps(env: Record<string, string | undefined>): ProctorDeps {
  const config = loadConfig(env);
  const models =
    config.judgeModels.length > 0
      ? config.judgeModels
      : config.judgeApiKey
        ? ['claude-sonnet-4-20250514', 'claude-sonnet-4-20250514', 'claude-sonnet-4-20250514']
        : [];
  return {
    store: openStore(env),
    facilitator: okxFacilitator(okxFacilitatorClient(config.okx)),
    registry: staticRegistry(config.targetsJson),
    http: targetHttp(),
    ...paying(config),
    judges: models.map((model) =>
      llmJudge({ apiUrl: config.judgeApiUrl, apiKey: config.judgeApiKey, model }),
    ),
    now: () => Date.now(),
    config: config.handler,
  };
}
