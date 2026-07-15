import { OKXFacilitatorClient } from '@okxweb3/x402-core/facilitator';
import type { FacilitatorClient } from '@okxweb3/x402-core/server';
import type { PaymentPayload } from '@okxweb3/x402-core/types';
import type { Facilitator } from '../payments/gate.js';

export interface OkxCredentials {
  apiKey: string;
  secretKey: string;
  passphrase: string;
}

function decodePayload(paymentHeader: string): PaymentPayload {
  return JSON.parse(Buffer.from(paymentHeader, 'base64').toString('utf8')) as PaymentPayload;
}

function encodeSettleHeader(settle: unknown): string {
  return Buffer.from(JSON.stringify(settle), 'utf8').toString('base64');
}

/** Facilitator backed by OKX's hosted facilitator API (verify → settle).
 *  Malformed payment headers report as unpaid; transport errors throw so the
 *  gate can answer 503 instead of silently re-challenging. */
export function okxFacilitator(client: FacilitatorClient): Facilitator {
  return {
    async verifyAndSettle(paymentHeader, accepts) {
      let payload: PaymentPayload;
      try {
        payload = decodePayload(paymentHeader);
      } catch {
        return { ok: false, reason: 'malformed payment header' };
      }
      const requirements = accepts[0];
      if (!requirements) return { ok: false, reason: 'no payment requirements configured' };
      const verify = await client.verify(payload, requirements);
      if (!verify.isValid) {
        return { ok: false, ...(verify.invalidReason ? { reason: verify.invalidReason } : {}) };
      }
      const settle = await client.settle(payload, requirements);
      if (!settle.success || !settle.transaction) {
        return { ok: false, ...(settle.errorReason ? { reason: settle.errorReason } : {}) };
      }
      return { ok: true, txHash: settle.transaction, responseHeader: encodeSettleHeader(settle) };
    },
  };
}

export function okxFacilitatorClient(creds: OkxCredentials): FacilitatorClient {
  return new OKXFacilitatorClient(creds);
}
