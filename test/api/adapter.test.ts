import { describe, expect, test } from 'vitest';
import { readRequest, writeResponse, type NodeRes } from '../../src/api/adapter.js';

function fakeRes(): NodeRes & { statusCode: number; headers: Record<string, string>; sent: string } {
  const res = {
    statusCode: 0,
    headers: {} as Record<string, string>,
    sent: '',
    setHeader(name: string, value: string) {
      res.headers[name] = value;
    },
    end(chunk: string) {
      res.sent = chunk;
    },
  };
  return res;
}

describe('readRequest', () => {
  test('extracts the X-PAYMENT header and a parsed object body', () => {
    const req = readRequest({
      headers: { 'x-payment': 'proof' },
      body: { targetAgentId: 'a1' },
    });
    expect(req.paymentHeader).toBe('proof');
    expect(req.body).toEqual({ targetAgentId: 'a1' });
  });

  test('missing header becomes null; multi-value header takes the first', () => {
    expect(readRequest({ headers: {}, body: {} }).paymentHeader).toBeNull();
    expect(
      readRequest({ headers: { 'x-payment': ['a', 'b'] }, body: {} }).paymentHeader,
    ).toBe('a');
  });

  test('a JSON string body is parsed; malformed JSON becomes an empty body', () => {
    expect(readRequest({ headers: {}, body: '{"agentId":"a1"}' }).body).toEqual({ agentId: 'a1' });
    expect(readRequest({ headers: {}, body: 'not json' }).body).toEqual({});
    expect(readRequest({ headers: {}, body: undefined }).body).toEqual({});
  });
});

describe('writeResponse', () => {
  test('writes status, json content type, and serialized body', () => {
    const res = fakeRes();
    writeResponse(res, { status: 402, body: { accepts: [] } });
    expect(res.statusCode).toBe(402);
    expect(res.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(res.sent)).toEqual({ accepts: [] });
  });
});
