import type { Grade, VerdictBond } from '../bond/ledger.js';
import { InMemoryStore, type ProctorStore, type StoredReport } from './store.js';

export interface StoreSnapshot {
  reports: StoredReport[];
  bonds: VerdictBond[];
  resolvedChallenges: string[];
}

export interface BlobStoreConfig {
  token: string;
  pathname: string;
}

/**
 * Durable ProctorStore backed by Vercel Blob (single JSON snapshot).
 * Hydrate once per warm instance; every mutation awaits a remote overwrite.
 */
export class DurableBlobStore implements ProctorStore {
  private reports: StoredReport[] = [];
  private bonds = new Map<string, VerdictBond>();
  private resolved = new Set<string>();
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly cfg: BlobStoreConfig) {}

  /** Pull remote snapshot. Always re-fetches so multi-lambda instances see each other. */
  async hydrate(): Promise<void> {
    const snap = await this.fetchSnapshot();
    if (snap) {
      this.reports = Array.isArray(snap.reports) ? snap.reports : [];
      this.bonds = new Map(
        (Array.isArray(snap.bonds) ? snap.bonds : []).map((b) => [b.verdictReceiptHash, b]),
      );
      this.resolved = new Set(
        Array.isArray(snap.resolvedChallenges) ? snap.resolvedChallenges : [],
      );
    }
  }

  private async ensureLoaded(): Promise<void> {
    await this.hydrate();
  }

  private async fetchSnapshot(): Promise<StoreSnapshot | null> {
    try {
      const listUrl = `https://blob.vercel-storage.com?prefix=${encodeURIComponent(this.cfg.pathname)}&limit=10`;
      const listRes = await fetch(listUrl, {
        headers: { Authorization: `Bearer ${this.cfg.token}` },
      });
      if (!listRes.ok) return null;
      const listed = (await listRes.json()) as { blobs?: Array<{ url: string; pathname: string }> };
      const hit =
        listed.blobs?.find(
          (b) => b.pathname === this.cfg.pathname || b.pathname.endsWith(this.cfg.pathname),
        ) ?? listed.blobs?.[0];
      if (!hit?.url) return null;
      const res = await fetch(hit.url, { cache: 'no-store' });
      if (!res.ok) return null;
      return (await res.json()) as StoreSnapshot;
    } catch {
      return null;
    }
  }

  private snapshot(): StoreSnapshot {
    return {
      reports: this.reports,
      bonds: [...this.bonds.values()],
      resolvedChallenges: [...this.resolved],
    };
  }

  private async persistNow(): Promise<void> {
    const body = JSON.stringify(this.snapshot());
    const res = await fetch(`https://blob.vercel-storage.com/${this.cfg.pathname}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${this.cfg.token}`,
        'Content-Type': 'application/json',
        'x-content-type': 'application/json',
        'x-api-version': '7',
        'x-add-random-suffix': 'false',
        'x-allow-overwrite': 'true',
        'x-access': 'public',
      },
      body,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`durable store write failed: HTTP ${res.status} ${text.slice(0, 200)}`);
    }
  }

  /** Serialize mutations so concurrent challenges don't clobber the snapshot. */
  private enqueue(op: () => Promise<void>): Promise<void> {
    const next = this.chain.then(op);
    this.chain = next.catch(() => undefined);
    return next;
  }

  async putBond(bond: VerdictBond): Promise<void> {
    await this.ensureLoaded();
    return this.enqueue(async () => {
      this.bonds.set(bond.verdictReceiptHash, bond);
      await this.persistNow();
    });
  }

  async getBond(verdictReceiptHash: string): Promise<VerdictBond | null> {
    await this.ensureLoaded();
    return this.bonds.get(verdictReceiptHash) ?? null;
  }

  async reportByReceiptHash(verdictReceiptHash: string): Promise<StoredReport | null> {
    await this.ensureLoaded();
    return this.reports.find((r) => r.report.receiptHash === verdictReceiptHash) ?? null;
  }

  async applySettlement(
    verdictReceiptHash: string,
    grade: Grade,
    bondRemainingUsdt: number,
  ): Promise<void> {
    await this.ensureLoaded();
    return this.enqueue(async () => {
      const entry = this.reports.find((r) => r.report.receiptHash === verdictReceiptHash);
      if (entry) {
        entry.report.grade = grade;
        entry.bondRemainingUsdt = bondRemainingUsdt;
      }
      const bond = this.bonds.get(verdictReceiptHash);
      if (bond) {
        bond.grade = grade;
        bond.remainingUsdt = bondRemainingUsdt;
      }
      await this.persistNow();
    });
  }

  async recordChallengeResolution(verdictReceiptHash: string, probeId: string): Promise<void> {
    await this.ensureLoaded();
    return this.enqueue(async () => {
      this.resolved.add(`${verdictReceiptHash}:${probeId}`);
      await this.persistNow();
    });
  }

  async isChallengeResolved(verdictReceiptHash: string, probeId: string): Promise<boolean> {
    await this.ensureLoaded();
    return this.resolved.has(`${verdictReceiptHash}:${probeId}`);
  }

  async putReport(entry: StoredReport): Promise<void> {
    await this.ensureLoaded();
    return this.enqueue(async () => {
      this.reports.push(entry);
      await this.persistNow();
    });
  }

  async latestReport(agentId: string): Promise<StoredReport | null> {
    await this.ensureLoaded();
    const mine = this.reports
      .filter((r) => r.report.agentId === agentId)
      .sort((a, b) => b.issuedAtMs - a.issuedAtMs);
    return mine[0] ?? null;
  }

  async allLatest(): Promise<StoredReport[]> {
    await this.ensureLoaded();
    const byAgent = new Map<string, StoredReport>();
    for (const entry of this.reports) {
      const current = byAgent.get(entry.report.agentId);
      if (!current || entry.issuedAtMs > current.issuedAtMs) {
        byAgent.set(entry.report.agentId, entry);
      }
    }
    return [...byAgent.values()];
  }
}

export function openStore(env: Record<string, string | undefined>): ProctorStore {
  const token = env.BLOB_READ_WRITE_TOKEN ?? env.PROCTOR_BLOB_TOKEN;
  if (!token) return new InMemoryStore();
  return new DurableBlobStore({
    token,
    pathname: env.PROCTOR_STATE_PATH ?? 'proctor/state.json',
  });
}
