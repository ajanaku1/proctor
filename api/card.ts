import type { IncomingMessage, ServerResponse } from 'node:http';
import { parseCardQuery, renderCardSvg } from '../src/site/card.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end('GET only');
    return;
  }
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const fields = parseCardQuery(url.searchParams);
    if (!fields) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('missing card fields: agentId, category, grade, overall, receipt');
      return;
    }
    const svg = renderCardSvg(fields);
    res.writeHead(200, {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(svg);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'internal error';
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(message);
  }
}
