import type { ApiResponse, ProctorRequest } from './handlers.js';

export interface NodeReq {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface NodeRes {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(chunk: string): void;
}

function parseBody(body: unknown): Record<string, unknown> {
  if (typeof body === 'string') {
    try {
      const parsed: unknown = JSON.parse(body);
      return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (typeof body === 'object' && body !== null) return body as Record<string, unknown>;
  return {};
}

function headerValue(req: NodeReq, name: string): string | null {
  const raw = req.headers[name];
  return Array.isArray(raw) ? (raw[0] ?? null) : (raw ?? null);
}

export function readRequest(req: NodeReq): ProctorRequest {
  // x402 v2 sends PAYMENT-SIGNATURE; X-PAYMENT is the v1 legacy header.
  const paymentHeader = headerValue(req, 'payment-signature') ?? headerValue(req, 'x-payment');
  return { paymentHeader, body: parseBody(req.body) };
}

export function writeResponse(res: NodeRes, response: ApiResponse): void {
  res.statusCode = response.status;
  res.setHeader('Content-Type', 'application/json');
  for (const [name, value] of Object.entries(response.headers ?? {})) {
    res.setHeader(name, value);
  }
  res.end(JSON.stringify(response.body));
}
