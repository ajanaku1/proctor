import {
  bondLive,
  issueBond,
  resolveChallenge,
  type ChallengeResolution,
  type VerdictBond,
} from '../bond/ledger.js';
import { ONCHAIN_RESEARCH_BANK, selectBattery, type BankProbe } from '../exam/banks/onchainResearch.js';
import { gradeExam, probePassed, type ReportCard } from '../exam/grader.js';
import { runExam, type Judge, type RunnerDeps, type TargetAgent } from '../exam/runner.js';
import {
  encodePaymentRequiredHeader,
  gatePayment,
  paymentRequiredFor,
  type Facilitator,
  type GateConfig,
} from '../payments/gate.js';
import { cardImageUrl } from '../site/card.js';
import { lookupAgent, type ProctorStore } from '../store/store.js';

export interface ResolvedAgent extends TargetAgent {
  category: string;
}

export interface ProctorConfig {
  payTo: string;
  network: `${string}:${string}`;
  asset: string;
  assetName: string;
  assetVersion: string;
  publicBaseUrl: string;
  examPriceUsdt: number;
  lookupPriceUsdt: number;
  challengePriceUsdt: number;
  bondCapUsdt: number;
  batterySize: number;
  examSpendBudgetUsdt: number;
  timeoutMs: number;
}

export interface ProctorDeps {
  store: ProctorStore;
  facilitator: Facilitator;
  registry: { resolve(agentId: string): Promise<ResolvedAgent | null> };
  http: RunnerDeps['http'];
  signPayment: RunnerDeps['signPayment'];
  payer: { payUsdt(to: string, amountUsdt: number): Promise<{ txHash: string }> };
  judges: Judge[];
  now(): number;
  config: ProctorConfig;
}

export interface ApiResponse {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

export interface ProctorRequest {
  paymentHeader: string | null;
  body: Record<string, unknown>;
}

function strField(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function numField(body: Record<string, unknown>, key: string): number | undefined {
  const value = body[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

interface Price {
  priceUsdt: number;
  description: string;
  path: string;
}

type GateOutcome =
  | { paid: true; txHash: string; responseHeaders: Record<string, string> }
  | { paid: false; response: ApiResponse };

function gateConfig(deps: ProctorDeps, price: Price): GateConfig {
  const { payTo, network, asset, assetName, assetVersion, publicBaseUrl } = deps.config;
  return {
    payTo,
    network,
    asset,
    assetName,
    assetVersion,
    resourceUrl: `${publicBaseUrl}${price.path}`,
    priceUsdt: price.priceUsdt,
    description: price.description,
  };
}

function paymentRequired(deps: ProctorDeps, price: Price, reason?: string): ApiResponse {
  const pr = paymentRequiredFor(gateConfig(deps, price));
  return {
    status: 402,
    body: { ...pr, ...(reason !== undefined ? { reason } : {}) },
    headers: { 'PAYMENT-REQUIRED': encodePaymentRequiredHeader(pr) },
  };
}

async function gate(paymentHeader: string, deps: ProctorDeps, price: Price): Promise<GateOutcome> {
  const result = await gatePayment(paymentHeader, gateConfig(deps, price), deps.facilitator);
  if (result.outcome === 'PAID') {
    const { txHash, responseHeader } = result.receipt;
    return {
      paid: true,
      txHash,
      responseHeaders: responseHeader !== undefined ? { 'PAYMENT-RESPONSE': responseHeader } : {},
    };
  }
  if (result.outcome === 'FACILITATOR_ERROR') {
    return { paid: false, response: { status: 503, body: { error: 'payment facilitator unavailable' } } };
  }
  return { paid: false, response: paymentRequired(deps, price, result.reason) };
}

function badRequest(message: string): ApiResponse {
  return { status: 400, body: { error: message } };
}

function notFound(message: string): ApiResponse {
  return { status: 404, body: { error: message } };
}

async function examine(
  target: ResolvedAgent,
  battery: BankProbe[],
  meta: { examId: string; seed: number },
  maxSpendUsdt: number,
  deps: ProctorDeps,
): Promise<ReportCard> {
  const { http, signPayment, judges, now } = deps;
  const run = await runExam(target, battery, { http, signPayment, judges, now }, {
    timeoutMs: deps.config.timeoutMs,
    maxSpendUsdt,
  });
  return gradeExam({ agentId: target.agentId, ...meta }, run.transcripts);
}

function examPrice(deps: ProctorDeps): Price {
  return { priceUsdt: deps.config.examPriceUsdt, description: 'Proctor exam', path: '/api/exam' };
}

function challengePrice(deps: ProctorDeps): Price {
  return {
    priceUsdt: deps.config.challengePriceUsdt,
    description: 'Proctor bond challenge',
    path: '/api/challenge',
  };
}

async function runPaidExam(
  target: ResolvedAgent,
  seed: number,
  deps: ProctorDeps,
): Promise<{ report: ReportCard; bond: VerdictBond }> {
  const issuedAtMs = deps.now();
  const examId = `exam-${target.agentId}-${issuedAtMs}-${seed}`;
  const battery = selectBattery(seed, deps.config.batterySize);
  const report = await examine(target, battery, { examId, seed }, deps.config.examSpendBudgetUsdt, deps);
  const bond = issueBond({
    examId,
    agentId: target.agentId,
    grade: report.grade,
    verdictReceiptHash: report.receiptHash,
    issuedAtMs,
    capUsdt: deps.config.bondCapUsdt,
  });
  await deps.store.putReport({
    report,
    issuedAtMs,
    category: target.category,
    bondRemainingUsdt: bond.remainingUsdt,
    published: false,
  });
  await deps.store.putBond(bond);
  return { report, bond };
}

export async function handleExam(req: ProctorRequest, deps: ProctorDeps): Promise<ApiResponse> {
  const targetAgentId = strField(req.body, 'targetAgentId');
  if (!targetAgentId) return badRequest('targetAgentId is required');
  if (req.paymentHeader === null) return paymentRequired(deps, examPrice(deps));
  const target = await deps.registry.resolve(targetAgentId);
  if (!target) return notFound(`unknown agent: ${targetAgentId}`);
  const payment = await gate(req.paymentHeader, deps, examPrice(deps));
  if (!payment.paid) return payment.response;

  const paymentReceipt = { txHash: payment.txHash };
  try {
    const seed = numField(req.body, 'seed') ?? deps.now() % 2 ** 31;
    const { report, bond } = await runPaidExam(target, seed, deps);
    const imageUrl = cardImageUrl(deps.config.publicBaseUrl, {
      agentId: report.agentId,
      category: target.category,
      grade: report.grade,
      overall: report.overall,
      bondUsdt: bond.remainingUsdt,
      receiptHash: report.receiptHash,
      issuedAtMs: bond.issuedAtMs,
    });
    return {
      status: 200,
      body: { report, bond, paymentReceipt, cardImageUrl: imageUrl },
      headers: payment.responseHeaders,
    };
  } catch {
    return {
      status: 500,
      body: { error: 'exam failed after payment settled; contact Proctor with this receipt', paymentReceipt },
      headers: payment.responseHeaders,
    };
  }
}

export async function handleLookup(req: ProctorRequest, deps: ProctorDeps): Promise<ApiResponse> {
  const agentId = strField(req.body, 'agentId');
  if (!agentId) return badRequest('agentId is required');
  const price: Price = {
    priceUsdt: deps.config.lookupPriceUsdt,
    description: 'Proctor grade lookup',
    path: '/api/lookup',
  };
  if (req.paymentHeader === null) return paymentRequired(deps, price);
  const payment = await gate(req.paymentHeader, deps, price);
  if (!payment.paid) return payment.response;
  return {
    status: 200,
    body: await lookupAgent(deps.store, agentId, deps.now()),
    headers: payment.responseHeaders,
  };
}

async function rerunProbe(bond: VerdictBond, probe: BankProbe, deps: ProctorDeps): Promise<boolean> {
  const target = await deps.registry.resolve(bond.agentId);
  if (!target) return false;
  // One probe gets one battery-share of the exam budget, not the whole budget:
  // a cheap challenge must not authorize exam-scale spending against the target.
  const perProbeBudget = deps.config.examSpendBudgetUsdt / deps.config.batterySize;
  const rerunId = `rerun-${bond.examId}-${probe.id}`;
  const report = await examine(target, [probe], { examId: rerunId, seed: 0 }, perProbeBudget, deps);
  const finding = report.findings[0];
  return finding !== undefined && probePassed(finding);
}

async function payOutUpheld(
  resolution: ChallengeResolution,
  bond: VerdictBond,
  probeId: string,
  challengerAddress: string,
  deps: ProctorDeps,
): Promise<ApiResponse> {
  let payout: { txHash: string };
  try {
    payout = await deps.payer.payUsdt(challengerAddress, resolution.payoutUsdt);
  } catch {
    // Leave bond, grade, and resolution untouched so the challenge can be retried.
    const body = { outcome: resolution.outcome, error: 'payout transfer failed; challenge unsettled — retry' };
    return { status: 502, body };
  }
  await deps.store.putBond(bond);
  await deps.store.applySettlement(bond.verdictReceiptHash, bond.grade, bond.remainingUsdt);
  await deps.store.recordChallengeResolution(bond.verdictReceiptHash, probeId);
  return {
    status: 200,
    body: {
      outcome: resolution.outcome,
      payoutUsdt: resolution.payoutUsdt,
      payoutTxHash: payout.txHash,
      downgradedGrade: resolution.downgradedGrade,
      receiptHash: resolution.receiptHash,
    },
  };
}

async function settleChallenge(
  settlement: { resolution: ChallengeResolution; bond: VerdictBond },
  probeId: string,
  challengerAddress: string,
  deps: ProctorDeps,
): Promise<ApiResponse> {
  const { resolution, bond } = settlement;
  if (resolution.outcome === 'DECLINED') {
    await deps.store.recordChallengeResolution(bond.verdictReceiptHash, probeId);
  }
  if (resolution.outcome !== 'UPHELD') {
    return { status: 200, body: { outcome: resolution.outcome, payoutUsdt: 0, receiptHash: resolution.receiptHash } };
  }
  return payOutUpheld(resolution, bond, probeId, challengerAddress, deps);
}

interface ChallengeContext {
  bond: VerdictBond;
  probe: BankProbe;
  originalPassed: boolean;
}

async function loadChallenge(
  verdictReceiptHash: string,
  probeId: string,
  deps: ProctorDeps,
): Promise<ChallengeContext | ApiResponse> {
  const bond = await deps.store.getBond(verdictReceiptHash);
  if (!bond) return notFound('unknown verdict');
  if (await deps.store.isChallengeResolved(verdictReceiptHash, probeId)) {
    return { status: 409, body: { error: 'this probe has already been challenged and resolved' } };
  }
  const report = await deps.store.reportByReceiptHash(verdictReceiptHash);
  const originalFinding = report?.report.findings.find((f) => f.probeId === probeId);
  const probe = ONCHAIN_RESEARCH_BANK.find((p) => p.id === probeId);
  if (!originalFinding || !probe) return notFound(`probe ${probeId} is not part of this verdict`);
  return { bond, probe, originalPassed: probePassed(originalFinding) };
}

export async function handleChallenge(req: ProctorRequest, deps: ProctorDeps): Promise<ApiResponse> {
  const verdictReceiptHash = strField(req.body, 'verdictReceiptHash');
  const probeId = strField(req.body, 'probeId');
  const challengerAddress = strField(req.body, 'challengerAddress');
  if (!verdictReceiptHash || !probeId || !challengerAddress) {
    return badRequest('verdictReceiptHash, probeId, and challengerAddress are required');
  }
  const price = challengePrice(deps);
  if (req.paymentHeader === null) return paymentRequired(deps, price);
  const payment = await gate(req.paymentHeader, deps, price);
  if (!payment.paid) return payment.response;

  const loaded = await loadChallenge(verdictReceiptHash, probeId, deps);
  if ('status' in loaded) return loaded;
  const { bond, probe, originalPassed } = loaded;
  const atMs = deps.now();
  const rerunPassed = bondLive(bond, atMs)
    ? await rerunProbe(bond, probe, deps)
    : originalPassed; // dead bond: skip the paid re-run; the ledger returns the terminal outcome
  const outcome = resolveChallenge(bond, {
    challengerId: challengerAddress,
    feePaidUsdt: deps.config.challengePriceUsdt,
    sectionId: probeId,
    originalSectionPassed: originalPassed,
    rerunSectionPassed: rerunPassed,
    atMs,
  });
  return settleChallenge(outcome, probeId, challengerAddress, deps);
}
