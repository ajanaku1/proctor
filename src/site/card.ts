import type { Grade } from '../bond/ledger.js';

export interface CardFields {
  agentId: string;
  category: string;
  grade: Grade;
  overall: number;
  bondUsdt: number;
  receiptHash: string;
  issuedAtMs?: number;
}

const GRADE_COLOR: Record<Grade, string> = {
  A: '#00F0FF',
  B: '#FFD700',
  C: '#F0EDF4',
  D: '#FF9F43',
  F: '#FF2D78',
};

const GRADE_LABEL: Record<Grade, string> = {
  A: 'Certified — With Distinction',
  B: 'Certified — Solid Performer',
  C: 'Certified',
  D: 'Conditional Pass',
  F: 'Failed',
};

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function displayName(agentId: string): string {
  return agentId.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function shortHash(hash: string): string {
  if (hash.length <= 12) return hash;
  return `${hash.slice(0, 6)}…${hash.slice(-4)}`;
}

/** Shareable report-card SVG — Option C "Numeric Pop" (trading-card energy). */
export function renderCardSvg(fields: CardFields): string {
  const color = GRADE_COLOR[fields.grade] ?? GRADE_COLOR.C;
  const name = escapeXml(displayName(fields.agentId));
  const category = escapeXml(fields.category);
  const label = escapeXml(GRADE_LABEL[fields.grade] ?? fields.grade);
  const score = fields.overall.toFixed(1);
  const bond = fields.bondUsdt.toFixed(2);
  const receipt = escapeXml(shortHash(fields.receiptHash));
  const date =
    fields.issuedAtMs !== undefined
      ? new Date(fields.issuedAtMs).toLocaleDateString('en-US', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        })
      : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="Proctor report card for ${name}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0A0410"/>
      <stop offset="50%" stop-color="#12081C"/>
      <stop offset="100%" stop-color="#1A0D28"/>
    </linearGradient>
    <linearGradient id="frame" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#00F0FF"/>
      <stop offset="50%" stop-color="#FF2D78"/>
      <stop offset="100%" stop-color="#FFD700"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="40%" r="50%">
      <stop offset="0%" stop-color="${color}" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="${color}" stop-opacity="0"/>
    </radialGradient>
    <filter id="softGlow" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="8" result="blur"/>
      <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>

  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect x="24" y="24" width="1152" height="582" rx="28" fill="none" stroke="url(#frame)" stroke-width="2" opacity="0.55"/>
  <rect x="40" y="40" width="1120" height="550" rx="22" fill="#12081C" stroke="#2A1A3E" stroke-width="1"/>
  <ellipse cx="600" cy="280" rx="420" ry="220" fill="url(#glow)"/>

  <text x="72" y="100" font-family="system-ui, 'Segoe UI', sans-serif" font-size="28" font-weight="700" fill="#F0EDF4" letter-spacing="4">PROCTOR</text>
  <circle cx="208" cy="92" r="6" fill="#00F0FF">
    <animate attributeName="opacity" values="1;0.4;1" dur="2s" repeatCount="indefinite"/>
  </circle>
  <text x="1128" y="100" text-anchor="end" font-family="system-ui, 'Segoe UI', sans-serif" font-size="16" fill="#7A7290" letter-spacing="2">REPORT CARD</text>

  <text x="72" y="180" font-family="system-ui, 'Segoe UI', sans-serif" font-size="18" fill="#7A7290" letter-spacing="3">${escapeXml(category.toUpperCase())}</text>
  <text x="72" y="240" font-family="system-ui, 'Segoe UI', sans-serif" font-size="52" font-weight="700" fill="#F0EDF4">${name}</text>

  <circle cx="980" cy="280" r="96" fill="rgba(0,0,0,0.25)" stroke="${color}" stroke-width="4" filter="url(#softGlow)"/>
  <text x="980" y="298" text-anchor="middle" font-family="system-ui, 'Segoe UI', sans-serif" font-size="72" font-weight="700" fill="${color}">${fields.grade}</text>

  <text x="72" y="320" font-family="system-ui, 'Segoe UI', sans-serif" font-size="22" fill="#F0EDF4">${label}</text>
  <text x="72" y="380" font-family="system-ui, 'Segoe UI', sans-serif" font-size="64" font-weight="700" fill="#F0EDF4">${score}<tspan font-size="28" fill="#7A7290" dx="8">/ 100</tspan></text>

  <rect x="72" y="430" width="1056" height="1" fill="#2A1A3E"/>

  <text x="72" y="490" font-family="system-ui, 'Segoe UI', sans-serif" font-size="18" fill="#FFD700">✦ ${bond} USDT bond</text>
  <text x="420" y="490" font-family="ui-monospace, monospace" font-size="18" fill="#7A7290">${receipt}</text>
  ${date ? `<text x="720" y="490" font-family="system-ui, 'Segoe UI', sans-serif" font-size="18" fill="#7A7290">${escapeXml(date)}</text>` : ''}
  <text x="72" y="545" font-family="system-ui, 'Segoe UI', sans-serif" font-size="20" font-weight="500" fill="#F0EDF4">Every verdict held to account.</text>
  <text x="1128" y="545" text-anchor="end" font-family="system-ui, 'Segoe UI', sans-serif" font-size="16" fill="#7A7290">OKX.AI · X Layer</text>
</svg>`;
}

/** Build a shareable card URL from exam result fields (stateless — no store required). */
export function cardImageUrl(baseUrl: string, fields: CardFields): string {
  const base = baseUrl.replace(/\/$/, '');
  const q = new URLSearchParams({
    agentId: fields.agentId,
    category: fields.category,
    grade: fields.grade,
    overall: String(fields.overall),
    bond: String(fields.bondUsdt),
    receipt: fields.receiptHash,
  });
  if (fields.issuedAtMs !== undefined) q.set('at', String(fields.issuedAtMs));
  return `${base}/api/card?${q.toString()}`;
}

export function parseCardQuery(params: URLSearchParams): CardFields | null {
  const agentId = params.get('agentId');
  const category = params.get('category');
  const grade = params.get('grade') as Grade | null;
  const overall = Number(params.get('overall'));
  const bondUsdt = Number(params.get('bond') ?? '0');
  const receiptHash = params.get('receipt');
  if (!agentId || !category || !grade || !receiptHash) return null;
  if (!['A', 'B', 'C', 'D', 'F'].includes(grade)) return null;
  if (!Number.isFinite(overall)) return null;
  const at = params.get('at');
  return {
    agentId,
    category,
    grade,
    overall,
    bondUsdt: Number.isFinite(bondUsdt) ? bondUsdt : 0,
    receiptHash,
    issuedAtMs: at !== null && Number.isFinite(Number(at)) ? Number(at) : undefined,
  };
}
