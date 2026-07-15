import { x402Client, x402HTTPClient } from '@okxweb3/x402-core/client';
import { ExactEvmScheme, toClientEvmSigner } from '@okxweb3/x402-evm';
import { createWalletClient, erc20Abi, http as viemHttp, publicActions } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import type { ProctorDeps } from '../api/handlers.js';
import type { RunnerDeps } from '../exam/runner.js';

export interface PayerConfig {
  privateKey: string; // dedicated burn wallet, env only — never the TEE wallet
  network: `${string}:${string}`; // CAIP-2, e.g. 'eip155:196'
  rpcUrl: string;
  usdtAddress: string;
}

const USDT_DECIMALS = 6;

function toHexKey(privateKey: string): `0x${string}` {
  return (privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`) as `0x${string}`;
}

/** Signs x402 v2 `exact` payments (EIP-3009) with a local key — the serverless
 *  stand-in for the CLI's TEE signer when the exam runner pays targets. */
export function localSignPayment(config: PayerConfig): RunnerDeps['signPayment'] {
  const account = privateKeyToAccount(toHexKey(config.privateKey));
  const client = new x402Client().register(
    config.network,
    new ExactEvmScheme(toClientEvmSigner(account)),
  );
  const httpClient = new x402HTTPClient(client);
  return async (paymentRequired) => {
    const payload = await httpClient.createPaymentPayload(paymentRequired);
    return httpClient.encodePaymentSignatureHeader(payload);
  };
}

/** Direct USDT transfer on X Layer for challenge payouts (2× the fee, from the
 *  bond wallet). X Layer charges no gas, but the account still signs normally. */
export function usdtPayer(config: PayerConfig): ProctorDeps['payer'] {
  const account = privateKeyToAccount(toHexKey(config.privateKey));
  const chainId = Number(config.network.split(':')[1] ?? '196');
  const wallet = createWalletClient({
    account,
    chain: {
      id: chainId,
      name: 'X Layer',
      nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
      rpcUrls: { default: { http: [config.rpcUrl] } },
    },
    transport: viemHttp(config.rpcUrl),
  }).extend(publicActions);
  return {
    async payUsdt(to, amountUsdt) {
      const atomic = Math.round(amountUsdt * 10 ** USDT_DECIMALS);
      if (atomic <= 0) {
        // A positive payout that rounds to 0 atomic units would settle on-chain
        // as a no-op while reporting "paid" — refuse rather than deliver nothing.
        throw new Error(`payout amount ${amountUsdt} USDT is below the minimum transferable unit`);
      }
      const txHash = await wallet.writeContract({
        address: config.usdtAddress as `0x${string}`,
        abi: erc20Abi,
        functionName: 'transfer',
        args: [to as `0x${string}`, BigInt(atomic)],
      });
      return { txHash };
    },
  };
}
