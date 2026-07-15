import type { IncomingMessage, ServerResponse } from 'node:http';
import { getDeps } from '../src/api/serve.js';
import { renderHome, renderAgent, renderChallenges } from '../src/site/render.js';
import type { VerdictBond } from '../src/bond/ledger.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET') {
    res.writeHead(405).end('GET only');
    return;
  }
  try {
    const deps = getDeps();
    const reports = await deps.store.allLatest();
    const bonds: VerdictBond[] = [];
    for (const r of reports) {
      const b = await deps.store.getBond(r.report.receiptHash);
      if (b) bonds.push(b);
    }

    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const agent = url.searchParams.get('agent');
    const view = url.searchParams.get('view');

    let html: string;
    if (agent) {
      html = renderAgent(reports, bonds, agent);
    } else if (view === 'challenges') {
      html = renderChallenges(reports, bonds);
    } else {
      html = renderHome(reports, bonds);
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'internal error';
    res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<html><body><h1>Error</h1><p>${message}</p></body></html>`);
  }
}
