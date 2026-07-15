import { describe, expect, test } from 'vitest';
import type { FacilitatorClient } from '@okxweb3/x402-core/server';
import type { PaymentRequirements } from '@okxweb3/x402-core/types';
import { okxFacilitator } from '../../src/deps/facilitator.js';

const ACCEPTS: PaymentRequirements[] = [
  {
    scheme: 'exact',
    network: 'eip155:196',
    amount: '5000000',
    asset: '0xusdt',
    payTo: '0xproctor',
    maxTimeoutSeconds: 300,
    extra: { name: 'USD₮0', version: '1' },
  },
];

const PAYLOAD = { x402Version: 2, accepted: ACCEPTS[0], payload: { signature: '0xsig' } };

function encode(payload: unknown): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
}

function fakeClient(overrides: Partial<FacilitatorClient> = {}): FacilitatorClient {
  return {
    verify: async () => ({ isValid: true }),
    settle: async () => ({ success: true, transaction: '0xsettled', network: 'eip155:196' }),
    getSupported: async () => ({ kinds: [], extensions: [], signers: {} }),
    ...overrides,
  };
}

describe('okxFacilitator', () => {
  test('verifies then settles a valid payment and returns the tx + settlement header', async () => {
    const calls: string[] = [];
    const facilitator = okxFacilitator(
      fakeClient({
        verify: async (payload, requirements) => {
          calls.push('verify');
          expect(payload).toEqual(PAYLOAD);
          expect(requirements).toEqual(ACCEPTS[0]);
          return { isValid: true };
        },
        settle: async () => {
          calls.push('settle');
          return { success: true, transaction: '0xsettled', network: 'eip155:196' };
        },
      }),
    );
    const result = await facilitator.verifyAndSettle(encode(PAYLOAD), ACCEPTS);
    expect(result.ok).toBe(true);
    expect(result.txHash).toBe('0xsettled');
    expect(calls).toEqual(['verify', 'settle']);
    const settleHeader = JSON.parse(
      Buffer.from(result.responseHeader as string, 'base64').toString('utf8'),
    ) as { transaction: string };
    expect(settleHeader.transaction).toBe('0xsettled');
  });

  test('an invalid payment reports the reason and never settles', async () => {
    let settled = 0;
    const facilitator = okxFacilitator(
      fakeClient({
        verify: async () => ({ isValid: false, invalidReason: 'expired authorization' }),
        settle: async () => {
          settled++;
          return { success: true, transaction: '0x1', network: 'eip155:196' };
        },
      }),
    );
    const result = await facilitator.verifyAndSettle(encode(PAYLOAD), ACCEPTS);
    expect(result).toEqual({ ok: false, reason: 'expired authorization' });
    expect(settled).toBe(0);
  });

  test('a settle failure reports ok:false with the error reason', async () => {
    const facilitator = okxFacilitator(
      fakeClient({
        settle: async () => ({
          success: false,
          transaction: '',
          network: 'eip155:196',
          errorReason: 'insufficient funds',
        }),
      }),
    );
    const result = await facilitator.verifyAndSettle(encode(PAYLOAD), ACCEPTS);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('insufficient funds');
  });

  test('a malformed payment header is unpaid, not a crash', async () => {
    const facilitator = okxFacilitator(fakeClient());
    const result = await facilitator.verifyAndSettle('not-base64-json!!!', ACCEPTS);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('malformed payment header');
  });

  test('a facilitator transport error propagates (gate maps it to 503)', async () => {
    const facilitator = okxFacilitator(
      fakeClient({
        verify: async () => {
          throw new Error('okx facilitator unreachable');
        },
      }),
    );
    await expect(facilitator.verifyAndSettle(encode(PAYLOAD), ACCEPTS)).rejects.toThrow(
      /unreachable/,
    );
  });
});
