import type { Network, PaymentRequired, PaymentRequirements } from '@okxweb3/x402-core/types';

export interface GateConfig {
  priceUsdt: number;
  payTo: string;
  network: Network; // CAIP-2, e.g. 'eip155:196'
  asset: string;
  assetName: string; // EIP-712 domain name, e.g. 'USD₮0'
  assetVersion: string; // EIP-712 domain version, e.g. '1'
  resourceUrl: string;
  description: string;
}

export interface Facilitator {
  verifyAndSettle(
    paymentHeader: string,
    accepts: PaymentRequirements[],
  ): Promise<{ ok: boolean; txHash?: string; reason?: string; responseHeader?: string }>;
}

export type GateResult =
  | { outcome: 'PAYMENT_REQUIRED'; status: 402; paymentRequired: PaymentRequired; reason?: string }
  | { outcome: 'PAID'; receipt: { txHash: string; responseHeader?: string } }
  | { outcome: 'FACILITATOR_ERROR'; status: 503 };

const USDT_DECIMALS = 6;
const MAX_TIMEOUT_SECONDS = 300;

export function toAtomicUsdt(priceUsdt: number): string {
  return String(Math.round(priceUsdt * 10 ** USDT_DECIMALS));
}

export function acceptsFor(config: GateConfig): PaymentRequirements[] {
  return [
    {
      scheme: 'exact',
      network: config.network,
      amount: toAtomicUsdt(config.priceUsdt),
      asset: config.asset,
      payTo: config.payTo,
      maxTimeoutSeconds: MAX_TIMEOUT_SECONDS,
      extra: { name: config.assetName, version: config.assetVersion },
    },
  ];
}

export function paymentRequiredFor(config: GateConfig): PaymentRequired {
  return {
    x402Version: 2,
    error: 'Payment required',
    resource: { url: config.resourceUrl, description: config.description, mimeType: '' },
    accepts: acceptsFor(config),
  };
}

export function encodePaymentRequiredHeader(paymentRequired: PaymentRequired): string {
  return Buffer.from(JSON.stringify(paymentRequired), 'utf8').toString('base64');
}

export async function gatePayment(
  paymentHeader: string | null,
  config: GateConfig,
  facilitator: Facilitator,
): Promise<GateResult> {
  const paymentRequired = paymentRequiredFor(config);
  if (!paymentHeader) {
    return { outcome: 'PAYMENT_REQUIRED', status: 402, paymentRequired };
  }
  let settled: Awaited<ReturnType<Facilitator['verifyAndSettle']>>;
  try {
    settled = await facilitator.verifyAndSettle(paymentHeader, paymentRequired.accepts);
  } catch {
    return { outcome: 'FACILITATOR_ERROR', status: 503 };
  }
  if (!settled.ok || !settled.txHash) {
    return {
      outcome: 'PAYMENT_REQUIRED',
      status: 402,
      paymentRequired,
      ...(settled.reason !== undefined ? { reason: settled.reason } : {}),
    };
  }
  return {
    outcome: 'PAID',
    receipt: {
      txHash: settled.txHash,
      ...(settled.responseHeader !== undefined ? { responseHeader: settled.responseHeader } : {}),
    },
  };
}
