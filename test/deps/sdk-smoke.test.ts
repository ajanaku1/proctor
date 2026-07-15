import { describe, expect, test } from 'vitest';
import { okxFacilitator, okxFacilitatorClient } from '../../src/deps/facilitator.js';
import { localSignPayment } from '../../src/deps/targetPayer.js';
import { paymentRequiredFor } from '../../src/payments/gate.js';

// Well-known throwaway test key (Hardhat account #0) — never funded, proves signing wires up.
const BURN = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

describe('OKX SDK wiring (real packages, no mocks)', () => {
  test('localSignPayment produces a valid v2 exact/EIP-3009 PAYMENT-SIGNATURE envelope', async () => {
    const cfg = {
      priceUsdt: 0.002,
      payTo: '0x2ec31068d6451510841578981081124a0f75cc64',
      network: 'eip155:196' as const,
      asset: '0x779ded0c9e1022225f8e0630b35a9b54be713736',
      assetName: 'USD₮0',
      assetVersion: '1',
      resourceUrl: 'https://x402.6551.io/okx/news_type',
      description: 'smoke',
    };
    const sign = localSignPayment({
      privateKey: BURN,
      network: 'eip155:196',
      rpcUrl: 'https://rpc.xlayer.tech',
      usdtAddress: cfg.asset,
    });
    const headers = await sign(paymentRequiredFor(cfg));
    expect(headers['PAYMENT-SIGNATURE']).toBeDefined();
    const decoded = JSON.parse(
      Buffer.from(headers['PAYMENT-SIGNATURE'] as string, 'base64').toString('utf8'),
    );
    expect(decoded.x402Version).toBe(2);
    expect(decoded.accepted.scheme).toBe('exact');
    expect(decoded.payload.signature).toMatch(/^0x[0-9a-f]+$/i);
    expect(decoded.payload.authorization.from.toLowerCase()).toBe(
      '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266',
    );
    expect(decoded.payload.authorization.value).toBe('2000');
  });

  test('okxFacilitatorClient constructs without throwing', () => {
    expect(() => okxFacilitator(okxFacilitatorClient({ apiKey: 'x', secretKey: 'y', passphrase: 'z' }))).not.toThrow();
  });
});
