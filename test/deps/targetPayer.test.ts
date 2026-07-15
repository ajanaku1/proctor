import { describe, expect, test } from 'vitest';
import { usdtPayer } from '../../src/deps/targetPayer.js';

// Hardhat account #0 — throwaway, unfunded.
const BURN = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

const CONFIG = {
  privateKey: BURN,
  network: 'eip155:196' as const,
  rpcUrl: 'https://rpc.xlayer.tech',
  usdtAddress: '0x779ded0c9e1022225f8e0630b35a9b54be713736',
};

describe('usdtPayer', () => {
  test('refuses a payout that rounds to a zero-value transfer', async () => {
    const payer = usdtPayer(CONFIG);
    // 0.0000004 USDT -> round(0.4) = 0 atomic; a 0-token transfer would look
    // "paid" while delivering nothing. Must throw, not send a no-op.
    await expect(payer.payUsdt('0xchallenger', 0.0000004)).rejects.toThrow(/zero|too small|amount/i);
  });
});
