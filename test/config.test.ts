import { describe, expect, test } from 'vitest';
import { loadConfig } from '../src/config.js';

const FULL_ENV = {
  PAY_TO_ADDRESS: '0xproctor',
  USDT_ASSET_ADDRESS: '0xusdt',
  OKX_API_KEY: 'ak',
  OKX_SECRET_KEY: 'sk',
  OKX_PASSPHRASE: 'pp',
  JUDGE_API_URL: 'https://llm.example/v1/chat/completions',
  JUDGE_API_KEY: 'sk-test',
  JUDGE_MODELS: 'model-a,model-b,model-c',
  TARGETS_JSON: '[]',
};

describe('loadConfig', () => {
  test('loads a full env into typed config with numeric defaults', () => {
    const cfg = loadConfig(FULL_ENV);
    expect(cfg.handler.payTo).toBe('0xproctor');
    expect(cfg.handler.network).toBe('eip155:196');
    expect(cfg.handler.assetName).toBe('USD₮0');
    expect(cfg.handler.assetVersion).toBe('1');
    expect(cfg.evmPrivateKey).toBeNull();
    expect(cfg.rpcUrl).toBe('https://rpc.xlayer.tech');
    expect(cfg.handler.examPriceUsdt).toBe(5);
    expect(cfg.handler.lookupPriceUsdt).toBe(0.02);
    expect(cfg.handler.challengePriceUsdt).toBe(0.05);
    expect(cfg.handler.bondCapUsdt).toBe(10);
    expect(cfg.handler.batterySize).toBe(8);
    expect(cfg.handler.examSpendBudgetUsdt).toBe(1);
    expect(cfg.handler.timeoutMs).toBe(15_000);
    expect(cfg.judgeModels).toEqual(['model-a', 'model-b', 'model-c']);
  });

  test('numeric overrides from env are parsed', () => {
    const cfg = loadConfig({ ...FULL_ENV, EXAM_PRICE_USDT: '7.5', BATTERY_SIZE: '4' });
    expect(cfg.handler.examPriceUsdt).toBe(7.5);
    expect(cfg.handler.batterySize).toBe(4);
  });

  test('rejects a non-numeric override', () => {
    expect(() => loadConfig({ ...FULL_ENV, EXAM_PRICE_USDT: 'five' })).toThrow(/EXAM_PRICE_USDT/);
  });

  test('names every missing required variable in one error', () => {
    expect(() => loadConfig({})).toThrow(/PAY_TO_ADDRESS.*OKX_PASSPHRASE/s);
  });

  test('omits judge models when LLM env is incomplete', () => {
    const cfg = loadConfig({
      PAY_TO_ADDRESS: '0xproctor',
      USDT_ASSET_ADDRESS: '0xusdt',
      OKX_API_KEY: 'ak',
      OKX_SECRET_KEY: 'sk',
      OKX_PASSPHRASE: 'pp',
    });
    expect(cfg.judgeModels).toEqual([]);
    expect(cfg.judgeApiKey).toBe('');
  });

  test('accepts JUDGE_API_KEY with Anthropic default URL and model', () => {
    const cfg = loadConfig({
      PAY_TO_ADDRESS: '0xproctor',
      USDT_ASSET_ADDRESS: '0xusdt',
      OKX_API_KEY: 'ak',
      OKX_SECRET_KEY: 'sk',
      OKX_PASSPHRASE: 'pp',
      JUDGE_API_KEY: 'sk-ant-test',
    });
    expect(cfg.judgeApiKey).toBe('sk-ant-test');
    expect(cfg.judgeApiUrl).toContain('api.anthropic.com');
    expect(cfg.judgeModels).toHaveLength(3);
    expect(cfg.judgeModels[0]).toContain('claude-sonnet');
  });
});
