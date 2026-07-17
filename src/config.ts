import type { ProctorConfig } from './api/handlers.js';

export interface ServiceConfig {
  handler: ProctorConfig;
  okx: { apiKey: string; secretKey: string; passphrase: string };
  judgeApiUrl: string;
  judgeApiKey: string;
  judgeModels: string[];
  targetsJson: string;
  evmPrivateKey: string | null; // burn wallet for paying targets + payouts; null = unconfigured
  rpcUrl: string;
}

type Env = Record<string, string | undefined>;

// Judge LLM is optional: missing JUDGE_* → empty panel; deterministic checks still grade.
const REQUIRED = [
  'PAY_TO_ADDRESS',
  'USDT_ASSET_ADDRESS',
  'OKX_API_KEY',
  'OKX_SECRET_KEY',
  'OKX_PASSPHRASE',
] as const;

function requireAll(env: Env): void {
  const missing = REQUIRED.filter((key) => !env[key]);
  if (missing.length > 0) {
    throw new Error(`missing required env: ${missing.join(', ')}`);
  }
}

function numeric(env: Env, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${key} must be numeric, got "${raw}"`);
  return value;
}

export function loadConfig(env: Env): ServiceConfig {
  requireAll(env);
  return {
    handler: {
      payTo: env.PAY_TO_ADDRESS as string,
      network: (env.X402_NETWORK ?? 'eip155:196') as `${string}:${string}`,
      asset: env.USDT_ASSET_ADDRESS as string,
      assetName: env.USDT_ASSET_NAME ?? 'USD₮0',
      assetVersion: env.USDT_ASSET_VERSION ?? '1',
      publicBaseUrl: env.PUBLIC_BASE_URL ?? '',
      examPriceUsdt: numeric(env, 'EXAM_PRICE_USDT', 5),
      lookupPriceUsdt: numeric(env, 'LOOKUP_PRICE_USDT', 0.02),
      challengePriceUsdt: numeric(env, 'CHALLENGE_PRICE_USDT', 0.05),
      bondCapUsdt: numeric(env, 'BOND_CAP_USDT', 5), // defaults to exam price — money we actually collected
      batterySize: numeric(env, 'BATTERY_SIZE', 8),
      examSpendBudgetUsdt: numeric(env, 'EXAM_SPEND_BUDGET_USDT', 1),
      timeoutMs: numeric(env, 'TIMEOUT_MS', 15_000),
    },
    okx: {
      apiKey: env.OKX_API_KEY as string,
      secretKey: env.OKX_SECRET_KEY as string,
      passphrase: env.OKX_PASSPHRASE as string,
    },
    // Anthropic Messages API. Set JUDGE_API_URL to override (e.g. for a proxy).
    // Accepts JUDGE_API_KEY or ANTHROPIC_API_KEY (Vercel env var).
    judgeApiUrl: env.JUDGE_API_URL || ((env.JUDGE_API_KEY || env.ANTHROPIC_API_KEY) ? 'https://api.anthropic.com/v1/messages' : ''),
    judgeApiKey: env.JUDGE_API_KEY || env.ANTHROPIC_API_KEY || '',
    judgeModels:
      (env.JUDGE_API_KEY || env.ANTHROPIC_API_KEY)
        ? (env.JUDGE_MODELS ?? 'claude-sonnet-4-20250514,claude-sonnet-4-20250514,claude-sonnet-4-20250514')
            .split(',')
            .map((model) => model.trim())
            .filter(Boolean)
        : [],
    targetsJson: env.TARGETS_JSON ?? '[]',
    evmPrivateKey: env.EVM_PRIVATE_KEY ?? null,
    rpcUrl: env.XLAYER_RPC_URL ?? 'https://rpc.xlayer.tech',
  };
}
