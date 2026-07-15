import { describe, expect, test } from 'vitest';
import {
  encodePaymentRequiredHeader,
  gatePayment,
  paymentRequiredFor,
  toAtomicUsdt,
} from '../../src/payments/gate.js';
import type { Facilitator, GateConfig } from '../../src/payments/gate.js';

const CONFIG: GateConfig = {
  priceUsdt: 0.02,
  payTo: '0xproctor',
  network: 'eip155:196',
  asset: '0xusdt-xlayer',
  assetName: 'USD₮0',
  assetVersion: '1',
  resourceUrl: 'https://proctor.example/api/lookup',
  description: 'Certified Agent Lookup',
};

function facilitator(overrides: Partial<Facilitator> = {}): Facilitator {
  return {
    verifyAndSettle: async () => ({ ok: true, txHash: '0xsettled' }),
    ...overrides,
  };
}

describe('toAtomicUsdt', () => {
  test('formats USDT prices as 6-decimal atomic strings', () => {
    expect(toAtomicUsdt(0.02)).toBe('20000');
    expect(toAtomicUsdt(5)).toBe('5000000');
    expect(toAtomicUsdt(0.001)).toBe('1000');
  });
});

describe('paymentRequiredFor', () => {
  test('builds an x402 v2 challenge matching the wire format', () => {
    const pr = paymentRequiredFor(CONFIG);
    expect(pr.x402Version).toBe(2);
    expect(pr.resource).toEqual({
      url: 'https://proctor.example/api/lookup',
      description: 'Certified Agent Lookup',
      mimeType: '',
    });
    expect(pr.accepts[0]).toMatchObject({
      scheme: 'exact',
      network: 'eip155:196',
      amount: '20000',
      asset: '0xusdt-xlayer',
      payTo: '0xproctor',
      maxTimeoutSeconds: 300,
      extra: { name: 'USD₮0', version: '1' },
    });
  });

  test('the encoded header round-trips through base64', () => {
    const pr = paymentRequiredFor(CONFIG);
    const header = encodePaymentRequiredHeader(pr);
    expect(JSON.parse(Buffer.from(header, 'base64').toString('utf8'))).toEqual(pr);
  });
});

describe('gatePayment', () => {
  test('replies 402 with the v2 challenge when no payment header is present', async () => {
    const result = await gatePayment(null, CONFIG, facilitator());
    expect(result.outcome).toBe('PAYMENT_REQUIRED');
    if (result.outcome !== 'PAYMENT_REQUIRED') return;
    expect(result.status).toBe(402);
    expect(result.paymentRequired.accepts[0]).toMatchObject({
      scheme: 'exact',
      network: 'eip155:196',
      asset: '0xusdt-xlayer',
      payTo: '0xproctor',
      amount: '20000',
    });
  });

  test('admits the caller and returns the settlement receipt on a valid payment', async () => {
    const result = await gatePayment('signed-proof', CONFIG, facilitator());
    expect(result.outcome).toBe('PAID');
    if (result.outcome !== 'PAID') return;
    expect(result.receipt.txHash).toBe('0xsettled');
  });

  test('passes the payment header and its own accepts terms to the facilitator', async () => {
    const seen: Array<{ proof: string; accepts: unknown[] }> = [];
    const f = facilitator({
      verifyAndSettle: async (proof, accepts) => {
        seen.push({ proof, accepts });
        return { ok: true, txHash: '0x1' };
      },
    });
    await gatePayment('signed-proof', CONFIG, f);
    expect(seen[0]?.proof).toBe('signed-proof');
    expect(seen[0]?.accepts[0]).toMatchObject({ amount: '20000' });
  });

  test('re-challenges with 402 and the rejection reason on an invalid payment', async () => {
    const f = facilitator({
      verifyAndSettle: async () => ({ ok: false, reason: 'insufficient amount' }),
    });
    const result = await gatePayment('bad-proof', CONFIG, f);
    expect(result.outcome).toBe('PAYMENT_REQUIRED');
    if (result.outcome !== 'PAYMENT_REQUIRED') return;
    expect(result.status).toBe(402);
    expect(result.reason).toBe('insufficient amount');
  });

  test('carries the settlement response header through on a paid call', async () => {
    const f = facilitator({
      verifyAndSettle: async () => ({ ok: true, txHash: '0x1', responseHeader: 'c2V0dGxlZA==' }),
    });
    const result = await gatePayment('signed-proof', CONFIG, f);
    expect(result.outcome).toBe('PAID');
    if (result.outcome !== 'PAID') return;
    expect(result.receipt.responseHeader).toBe('c2V0dGxlZA==');
  });

  test('fails closed with 503 when the facilitator errors — never settles blind', async () => {
    const f = facilitator({
      verifyAndSettle: async () => {
        throw new Error('facilitator down');
      },
    });
    const result = await gatePayment('signed-proof', CONFIG, f);
    expect(result.outcome).toBe('FACILITATOR_ERROR');
    if (result.outcome !== 'FACILITATOR_ERROR') return;
    expect(result.status).toBe(503);
  });
});
