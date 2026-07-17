import { createHash } from 'node:crypto';

export const CHALLENGE_WINDOW_MS = 48 * 60 * 60 * 1000;

export type Grade = 'A' | 'B' | 'C' | 'D' | 'F';

export interface VerdictBond {
  examId: string;
  agentId: string;
  grade: Grade;
  verdictReceiptHash: string;
  issuedAtMs: number;
  capUsdt: number;
  remainingUsdt: number;
  expiresAtMs: number;
}

export interface ChallengeInput {
  challengerId: string;
  feePaidUsdt: number;
  sectionId: string;
  originalSectionPassed: boolean;
  rerunSectionPassed: boolean;
  atMs: number;
}

export type ChallengeOutcome = 'UPHELD' | 'DECLINED' | 'WINDOW_EXPIRED' | 'BOND_EXHAUSTED';

export interface ChallengeResolution {
  outcome: ChallengeOutcome;
  payoutUsdt: number;
  downgradedGrade?: Grade;
  receiptHash: string;
}

const GRADES: readonly Grade[] = ['A', 'B', 'C', 'D', 'F'];

export function downgradeGrade(grade: Grade): Grade {
  const next = GRADES[Math.min(GRADES.indexOf(grade) + 1, GRADES.length - 1)];
  return next ?? 'F';
}

export function issueBond(input: {
  examId: string;
  agentId: string;
  grade: Grade;
  verdictReceiptHash: string;
  issuedAtMs: number;
  capUsdt: number;
}): VerdictBond {
  return {
    ...input,
    remainingUsdt: input.capUsdt,
    expiresAtMs: input.issuedAtMs + CHALLENGE_WINDOW_MS,
  };
}

function receiptHash(bond: VerdictBond, challenge: ChallengeInput, outcome: ChallengeOutcome, payoutUsdt: number): string {
  const canonical = JSON.stringify({
    examId: bond.examId,
    agentId: bond.agentId,
    challengerId: challenge.challengerId,
    sectionId: challenge.sectionId,
    atMs: challenge.atMs,
    outcome,
    payoutUsdt,
  });
  return createHash('sha256').update(canonical).digest('hex');
}

export function bondLive(bond: VerdictBond, atMs: number): boolean {
  return atMs <= bond.expiresAtMs && bond.remainingUsdt > 0;
}

function decideOutcome(bond: VerdictBond, challenge: ChallengeInput): ChallengeOutcome {
  if (challenge.atMs > bond.expiresAtMs) return 'WINDOW_EXPIRED';
  if (bond.remainingUsdt <= 0) return 'BOND_EXHAUSTED';
  if (challenge.rerunSectionPassed === challenge.originalSectionPassed) return 'DECLINED';
  return 'UPHELD';
}

export function resolveChallenge(
  bond: VerdictBond,
  challenge: ChallengeInput,
): { resolution: ChallengeResolution; bond: VerdictBond } {
  const outcome = decideOutcome(bond, challenge);
  // Payout = challenger's fee refunded + 10% bonus from Proctor
  const payoutUsdt =
    outcome === 'UPHELD' ? Math.min(1.1 * challenge.feePaidUsdt, bond.remainingUsdt) : 0;
  const downgradedGrade = outcome === 'UPHELD' ? downgradeGrade(bond.grade) : undefined;
  const resolution: ChallengeResolution = {
    outcome,
    payoutUsdt,
    ...(downgradedGrade !== undefined ? { downgradedGrade } : {}),
    receiptHash: receiptHash(bond, challenge, outcome, payoutUsdt),
  };
  return {
    resolution,
    bond: {
      ...bond,
      remainingUsdt: bond.remainingUsdt - payoutUsdt,
      grade: downgradedGrade ?? bond.grade,
    },
  };
}
