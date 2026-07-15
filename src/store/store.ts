import type { Grade, VerdictBond } from '../bond/ledger.js';
import type { ReportCard } from '../exam/grader.js';

export interface StoredReport {
  report: ReportCard;
  issuedAtMs: number;
  category: string;
  bondRemainingUsdt: number;
  published: boolean;
}

export interface GradeStore {
  putReport(entry: StoredReport): Promise<void>;
  latestReport(agentId: string): Promise<StoredReport | null>;
  allLatest(): Promise<StoredReport[]>;
}

export interface ProctorStore extends GradeStore {
  putBond(bond: VerdictBond): Promise<void>;
  getBond(verdictReceiptHash: string): Promise<VerdictBond | null>;
  reportByReceiptHash(verdictReceiptHash: string): Promise<StoredReport | null>;
  applySettlement(
    verdictReceiptHash: string,
    grade: Grade,
    bondRemainingUsdt: number,
  ): Promise<void>;
  recordChallengeResolution(verdictReceiptHash: string, probeId: string): Promise<void>;
  isChallengeResolved(verdictReceiptHash: string, probeId: string): Promise<boolean>;
}

export class InMemoryStore implements ProctorStore {
  private readonly reports: StoredReport[] = [];
  private readonly bonds = new Map<string, VerdictBond>();
  private readonly resolvedChallenges = new Set<string>();

  async putBond(bond: VerdictBond): Promise<void> {
    this.bonds.set(bond.verdictReceiptHash, bond);
  }

  async getBond(verdictReceiptHash: string): Promise<VerdictBond | null> {
    return this.bonds.get(verdictReceiptHash) ?? null;
  }

  async reportByReceiptHash(verdictReceiptHash: string): Promise<StoredReport | null> {
    return this.reports.find((r) => r.report.receiptHash === verdictReceiptHash) ?? null;
  }

  async applySettlement(
    verdictReceiptHash: string,
    grade: Grade,
    bondRemainingUsdt: number,
  ): Promise<void> {
    const entry = await this.reportByReceiptHash(verdictReceiptHash);
    if (!entry) return;
    entry.report.grade = grade;
    entry.bondRemainingUsdt = bondRemainingUsdt;
  }

  async recordChallengeResolution(verdictReceiptHash: string, probeId: string): Promise<void> {
    this.resolvedChallenges.add(`${verdictReceiptHash}:${probeId}`);
  }

  async isChallengeResolved(verdictReceiptHash: string, probeId: string): Promise<boolean> {
    return this.resolvedChallenges.has(`${verdictReceiptHash}:${probeId}`);
  }

  async putReport(entry: StoredReport): Promise<void> {
    this.reports.push(entry);
  }

  async latestReport(agentId: string): Promise<StoredReport | null> {
    const mine = this.reports
      .filter((r) => r.report.agentId === agentId)
      .sort((a, b) => b.issuedAtMs - a.issuedAtMs);
    return mine[0] ?? null;
  }

  async allLatest(): Promise<StoredReport[]> {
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

export type LookupResult =
  | { status: 'UNGRADED' }
  | {
      status: 'GRADED';
      grade: Grade;
      certificationAgeMs: number;
      categoryRank: number;
      categorySize: number;
      bondRemainingUsdt: number;
    };

export async function lookupAgent(
  store: GradeStore,
  agentId: string,
  nowMs: number,
): Promise<LookupResult> {
  const entry = await store.latestReport(agentId);
  if (!entry) return { status: 'UNGRADED' };
  const peers = (await store.allLatest())
    .filter((r) => r.category === entry.category)
    .sort((a, b) => b.report.overall - a.report.overall);
  const rank = peers.findIndex((r) => r.report.agentId === agentId) + 1;
  return {
    status: 'GRADED',
    grade: entry.report.grade,
    certificationAgeMs: nowMs - entry.issuedAtMs,
    categoryRank: rank,
    categorySize: peers.length,
    bondRemainingUsdt: entry.bondRemainingUsdt,
  };
}
