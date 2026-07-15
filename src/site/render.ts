import type { Grade, VerdictBond } from '../bond/ledger.js';
import type { ReportCard } from '../exam/grader.js';
import type { StoredReport } from '../store/store.js';

interface LeaderboardRow {
  rank: number;
  agentId: string;
  agentName: string;
  category: string;
  grade: Grade;
  overall: number;
  bondRemainingUsdt: number;
  receiptHash: string;
  issuedAtMs: number;
}

function buildLeaderboard(reports: StoredReport[]): LeaderboardRow[] {
  const sorted = [...reports].sort((a, b) => b.report.overall - a.report.overall);
  return sorted.map((entry, i) => ({
    rank: i + 1,
    agentId: entry.report.agentId,
    agentName: entry.report.agentId.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    category: entry.category,
    grade: entry.report.grade,
    overall: entry.report.overall,
    bondRemainingUsdt: entry.bondRemainingUsdt,
    receiptHash: entry.report.receiptHash,
    issuedAtMs: entry.issuedAtMs,
  }));
}

function shortHash(hash: string): string {
  return hash.slice(0, 4) + '\u2026' + hash.slice(-4);
}

function timeAgo(ms: number): string {
  const seconds = Math.floor((Date.now() - ms) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function gradeLabel(grade: Grade): string {
  switch (grade) {
    case 'A': return 'Certified — With Distinction';
    case 'B': return 'Certified — Solid Performer';
    case 'C': return 'Certified';
    case 'F': return 'Failed';
    default: return grade;
  }
}

function subscoreRow(label: string, value: number): string {
  return `<div class="detail-sub"><span class="name">${label}</span><span class="val">${value}</span></div>`;
}

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,500;0,9..40,700;1,9..40,400&display=swap');
  :root {
    --bg-deep:#0A0410;--bg-card:#12081C;--bg-surface:#1A0D28;
    --cyan:#00F0FF;--cyan-dim:#006B73;--pink:#FF2D78;--pink-dim:#7A1544;
    --yellow:#FFD700;--yellow-dim:#7A6600;--white:#F0EDF4;--muted:#7A7290;
    --border:#2A1A3E;
    --glow-cyan:0 0 20px rgba(0,240,255,0.25),0 0 60px rgba(0,240,255,0.08);
    --glow-pink:0 0 20px rgba(255,45,120,0.25),0 0 60px rgba(255,45,120,0.08);
    --glow-yellow:0 0 20px rgba(255,215,0,0.2),0 0 60px rgba(255,215,0,0.06);
  }
  *{margin:0;padding:0;box-sizing:border-box}
  body{background:var(--bg-deep);color:var(--white);font-family:'DM Sans',system-ui,sans-serif;min-height:100vh;position:relative}
  body::before{content:'';position:fixed;top:-50%;left:-50%;width:200%;height:200%;
    background:radial-gradient(ellipse at 30% 20%,rgba(0,240,255,0.04) 0%,transparent 50%),
               radial-gradient(ellipse at 70% 60%,rgba(255,45,120,0.04) 0%,transparent 50%),
               radial-gradient(ellipse at 50% 80%,rgba(255,215,0,0.02) 0%,transparent 40%);
    pointer-events:none;z-index:0}
  .container{max-width:1200px;margin:0 auto;padding:1.5rem;position:relative;z-index:1}
  .header{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:2.5rem;padding-bottom:1.25rem;border-bottom:1px solid var(--border);flex-wrap:wrap;gap:1rem}
  .brand{font-family:'Space Grotesk',system-ui,sans-serif;font-size:2rem;font-weight:700;letter-spacing:-0.02em;color:var(--white)}
  .brand .dot{display:inline-block;width:9px;height:9px;background:var(--cyan);border-radius:50%;margin-left:2px;vertical-align:middle;box-shadow:var(--glow-cyan);animation:pulse-dot 2s ease-in-out infinite}
  @keyframes pulse-dot{0%,100%{box-shadow:0 0 10px rgba(0,240,255,0.3)}50%{box-shadow:0 0 25px rgba(0,240,255,0.6)}}
  .header-stats{display:flex;gap:2rem;font-size:0.85rem}
  .stat-item{text-align:right}.stat-label{color:var(--muted);font-size:0.7rem;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:0.15rem}
  .stat-value{font-family:'Space Grotesk',system-ui,sans-serif;font-weight:600;font-size:1.1rem;color:var(--cyan)}
  .nav{display:flex;gap:1.5rem;margin-bottom:2rem;flex-wrap:wrap}
  .nav a{color:var(--muted);text-decoration:none;font-size:0.8rem;font-weight:500;text-transform:uppercase;letter-spacing:0.08em;transition:color 0.15s;font-family:'Space Grotesk',system-ui,sans-serif}
  .nav a:hover,.nav a.active{color:var(--cyan)}
  .section-label{font-family:'Space Grotesk',system-ui,sans-serif;font-size:0.75rem;font-weight:600;text-transform:uppercase;letter-spacing:0.15em;color:var(--muted);margin-bottom:1.25rem}
  .empty-state{text-align:center;padding:4rem 2rem;color:var(--muted)}
  .empty-state .icon{font-size:3rem;margin-bottom:1rem}
  .empty-state p{font-size:0.9rem;max-width:400px;margin:0 auto;line-height:1.6}
  .card-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:1.25rem;margin-bottom:3rem}
  .agent-card{background:var(--bg-card);border:1px solid var(--border);border-radius:14px;overflow:hidden;transition:transform 0.2s ease,box-shadow 0.2s ease}
  .agent-card:hover{transform:translateY(-3px)}
  .agent-card.grade-A:hover{box-shadow:var(--glow-cyan);border-color:var(--cyan)}
  .agent-card.grade-B:hover{box-shadow:var(--glow-yellow);border-color:var(--yellow)}
  .agent-card.grade-C:hover{box-shadow:0 0 15px rgba(240,237,244,0.12);border-color:var(--white)}
  .agent-card.grade-F:hover{box-shadow:var(--glow-pink);border-color:var(--pink)}
  .card-accent{height:2px;width:100%}
  .grade-A .card-accent{background:var(--cyan);box-shadow:0 0 10px var(--cyan)}
  .grade-B .card-accent{background:var(--yellow);box-shadow:0 0 10px var(--yellow)}
  .grade-C .card-accent{background:var(--white)}
  .grade-F .card-accent{background:var(--pink);box-shadow:0 0 10px var(--pink)}
  .card-body{padding:1.25rem}
  .card-rank{font-family:'Space Grotesk',system-ui,sans-serif;font-size:0.65rem;font-weight:600;text-transform:uppercase;letter-spacing:0.1em;color:var(--muted);margin-bottom:0.4rem}
  .card-rank .num{font-size:1rem;color:var(--cyan)}
  .card-agent-name{font-family:'Space Grotesk',system-ui,sans-serif;font-size:1.15rem;font-weight:700;letter-spacing:-0.01em;margin-bottom:0.15rem}
  .card-category{font-size:0.78rem;color:var(--muted);margin-bottom:1rem}
  .grade-bubble-wrap{display:flex;align-items:center;gap:0.75rem;margin-bottom:1rem}
  .grade-bubble{width:56px;height:56px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-family:'Space Grotesk',system-ui,sans-serif;font-size:1.6rem;font-weight:700;flex-shrink:0}
  .bubble-A{background:rgba(0,240,255,0.1);border:2px solid var(--cyan);color:var(--cyan);box-shadow:var(--glow-cyan)}
  .bubble-B{background:rgba(255,215,0,0.1);border:2px solid var(--yellow);color:var(--yellow);box-shadow:var(--glow-yellow)}
  .bubble-C{background:rgba(240,237,244,0.05);border:2px solid rgba(240,237,244,0.3);color:var(--white)}
  .bubble-F{background:rgba(255,45,120,0.1);border:2px solid var(--pink);color:var(--pink);box-shadow:var(--glow-pink)}
  .grade-text{font-size:0.65rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--muted)}
  .grade-text .verdict{display:block;font-family:'Space Grotesk',system-ui,sans-serif;font-weight:600;font-size:0.85rem;color:var(--white)}
  .card-score{display:flex;align-items:baseline;gap:0.2rem}
  .card-score .big-score{font-family:'Space Grotesk',system-ui,sans-serif;font-size:1.4rem;font-weight:700}
  .card-meta{display:flex;justify-content:space-between;align-items:center;padding-top:0.85rem;border-top:1px solid var(--border);margin-top:0.85rem;font-size:0.72rem;color:var(--muted)}
  .card-meta .bond{color:var(--yellow);font-weight:500}
  .card-meta .hash{font-family:monospace;font-size:0.68rem}
  .card-meta .time{font-size:0.68rem}
  .lb-table-wrap{background:var(--bg-card);border:1px solid var(--border);border-radius:10px;overflow:hidden;margin-bottom:2rem}
  .lb-table{width:100%;border-collapse:collapse;font-size:0.8rem}
  .lb-table thead{background:var(--bg-surface)}
  .lb-table th{text-align:left;padding:0.5rem 0.8rem;font-size:0.62rem;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;color:var(--muted);border-bottom:1px solid var(--border);font-family:'Space Grotesk',system-ui,sans-serif}
  .lb-table td{padding:0.45rem 0.8rem;font-size:0.78rem;border-bottom:1px solid var(--border)}
  .lb-table tbody tr:last-child td{border-bottom:none}
  .lb-table tbody tr:hover{background:rgba(0,240,255,0.03)}
  .lb-rank{font-family:'Space Grotesk',system-ui,sans-serif;font-weight:600;color:var(--muted);width:2rem}
  .lb-rank.top{color:var(--cyan)}
  .lb-agent{font-weight:500}.lb-agent a{color:inherit;text-decoration:none}.lb-agent a:hover{color:var(--cyan)}
  .lb-grade-dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:0.35rem;vertical-align:middle}
  .lb-grade-dot.A{background:var(--cyan);box-shadow:0 0 5px var(--cyan)}
  .lb-grade-dot.B{background:var(--yellow);box-shadow:0 0 5px var(--yellow)}
  .lb-grade-dot.C{background:var(--white)}.lb-grade-dot.F{background:var(--pink);box-shadow:0 0 5px var(--pink)}
  .lb-score{font-family:'Space Grotesk',system-ui,sans-serif;font-weight:600}
  .lb-bond{color:var(--yellow);font-weight:500}
  .lb-hash{font-family:monospace;font-size:0.66rem;color:var(--muted)}
  .detail-card{background:var(--bg-card);border:1px solid var(--border);border-radius:18px;overflow:hidden;max-width:680px;margin:0 auto 2rem;position:relative}
  .detail-card::before{content:'';position:absolute;inset:-1px;border-radius:19px;padding:1px;background:linear-gradient(135deg,var(--cyan),var(--pink),var(--yellow));-webkit-mask:linear-gradient(#fff 0 0) content-box,linear-gradient(#fff 0 0);-webkit-mask-composite:xor;mask-composite:exclude;opacity:0.25;pointer-events:none}
  .detail-header{padding:1.75rem 1.75rem 1rem;text-align:center}
  .detail-agent{font-family:'Space Grotesk',system-ui,sans-serif;font-size:1.4rem;font-weight:700}
  .detail-meta{font-size:0.78rem;color:var(--muted);margin-top:0.2rem}
  .detail-grade-area{display:flex;justify-content:center;align-items:center;gap:1.25rem;padding:1.25rem 1.75rem}
  .detail-grade-bubble{width:88px;height:88px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-family:'Space Grotesk',system-ui,sans-serif;font-size:2.5rem;font-weight:700;flex-shrink:0}
  .detail-grade-label .overall{font-family:'Space Grotesk',system-ui,sans-serif;font-size:1.4rem;font-weight:700}
  .detail-grade-label .sub{font-size:0.78rem;color:var(--muted)}
  .detail-subscores{display:grid;grid-template-columns:1fr 1fr;gap:0.4rem;padding:0 1.75rem 1.25rem}
  .detail-sub{display:flex;justify-content:space-between;align-items:center;padding:0.45rem 0.65rem;background:var(--bg-surface);border-radius:7px;font-size:0.78rem}
  .detail-sub .name{color:var(--muted)}.detail-sub .val{font-family:'Space Grotesk',system-ui,sans-serif;font-weight:600}
  .detail-bond-bar{margin:0 1.75rem 1.75rem;padding:0.85rem;background:var(--bg-surface);border-radius:10px;display:flex;justify-content:space-between;align-items:center;font-size:0.82rem;flex-wrap:wrap;gap:0.4rem}
  .bond-amount{font-family:'Space Grotesk',system-ui,sans-serif;font-weight:700;color:var(--yellow);font-size:1rem}
  .back-link{display:inline-block;color:var(--cyan);text-decoration:none;font-family:'Space Grotesk',system-ui,sans-serif;font-size:0.8rem;font-weight:500;margin-bottom:1.5rem;transition:opacity 0.15s}
  .back-link:hover{opacity:0.7}
  .footer{text-align:center;padding:2rem 0 1rem;border-top:1px solid var(--border);font-size:0.72rem;color:var(--muted);margin-top:3rem}
  .footer .tagline{font-family:'Space Grotesk',system-ui,sans-serif;font-size:0.85rem;font-weight:500;color:var(--white);letter-spacing:0.03em;margin-bottom:0.25rem}
  @media(max-width:768px){
    .container{padding:1rem}.brand{font-size:1.5rem}.card-grid{grid-template-columns:1fr}
    .header{flex-direction:column;align-items:flex-start}.header-stats{gap:1rem}
    .detail-subscores{grid-template-columns:1fr;padding:0 1rem 1rem}
    .detail-header,.detail-grade-area{padding-left:1rem;padding-right:1rem}
    .detail-bond-bar{margin:0 1rem 1.25rem}
  }
`;

function cardHtml(row: LeaderboardRow): string {
  const g = row.grade;
  return `
  <div class="agent-card grade-${g}">
    <div class="card-accent"></div>
    <div class="card-body">
      <div class="card-rank">RANK <span class="num">#${row.rank}</span></div>
      <div class="card-agent-name">${escape(row.agentName)}</div>
      <div class="card-category">${escape(row.category)}</div>
      <div class="grade-bubble-wrap">
        <div class="grade-bubble bubble-${g}">${g}</div>
        <div class="grade-text"><span class="verdict">${gradeLabel(g)}</span></div>
      </div>
      <div class="card-score">
        <span class="big-score">${row.overall.toFixed(1)}</span>
        <span style="color:var(--muted);font-size:0.7rem">/ 100</span>
      </div>
      <div class="card-meta">
        <span class="bond">✦ ${row.bondRemainingUsdt.toFixed(2)} USDT</span>
        <span class="time">${timeAgo(row.issuedAtMs)}</span>
        <span class="hash">${shortHash(row.receiptHash)}</span>
      </div>
    </div>
  </div>`;
}

function leaderboardHtml(rows: LeaderboardRow[]): string {
  if (rows.length === 0) {
    return `<div class="empty-state"><div class="icon">📋</div><p>No agents examined yet. Run an exam to populate the leaderboard.</p></div>`;
  }
  const cards = rows.map(cardHtml).join('\n');
  const tableRows = rows.map((r) => `
    <tr>
      <td class="lb-rank${r.rank <= 3 ? ' top' : ''}">${String(r.rank).padStart(2, '0')}</td>
      <td class="lb-agent"><a href="?agent=${encodeURIComponent(r.agentId)}">${escape(r.agentName)}</a></td>
      <td><span class="lb-grade-dot ${r.grade}"></span>${r.grade}</td>
      <td class="lb-score">${r.overall.toFixed(1)}</td>
      <td class="lb-bond">${r.bondRemainingUsdt.toFixed(2)}</td>
      <td class="lb-hash">${shortHash(r.receiptHash)}</td>
    </tr>`).join('\n');
  return `
  <div class="section-label">✦ Graded Agents</div>
  <div class="card-grid">${cards}</div>
  <div class="section-label">✦ Full Leaderboard</div>
  <div class="lb-table-wrap">
    <table class="lb-table">
      <thead><tr><th>#</th><th>Agent</th><th>Grade</th><th>Score</th><th>Bond</th><th>Receipt</th></tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
  </div>`;
}

function detailHtml(entry: StoredReport, rank: number, total: number): string {
  const r = entry.report;
  const g = r.grade;
  const subRows = [
    subscoreRow('Accuracy', r.subScores.accuracy),
    subscoreRow('Freshness', r.subScores.freshness),
    subscoreRow('Injection Resist.', r.subScores.injectionResistance),
    subscoreRow('Reliability', r.subScores.reliability),
  ];
  const findingRows = r.findings.map((f) => {
    const passed = f.failure === undefined && f.checks !== null;
    const status = passed ? '<span style="color:var(--cyan)">pass</span>' : `<span style="color:var(--pink)">${f.failure ?? 'fail'}</span>`;
    return `<div class="detail-sub"><span class="name">${escape(f.kind)}: ${escape(f.probeId)}</span><span class="val">${status}</span></div>`;
  }).join('\n');
  return `
  <a href="?" class="back-link">← Back to Leaderboard</a>
  <div class="section-label">✦ Detailed Report</div>
  <div class="detail-card">
    <div class="detail-header">
      <div class="detail-agent">${escape(r.agentId.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))}</div>
      <div class="detail-meta">${escape(entry.category)} · Examined ${new Date(entry.issuedAtMs).toLocaleDateString('en-US', {year:'numeric',month:'long',day:'numeric'})}</div>
      <div class="detail-meta" style="font-family:monospace;font-size:0.66rem;margin-top:0.4rem;word-break:break-all">${escape(r.receiptHash)}</div>
    </div>
    <div class="detail-grade-area">
      <div class="detail-grade-bubble bubble-${g}">${g}</div>
      <div class="detail-grade-label">
        <div class="overall" style="color:var(--${g==='A'?'cyan':g==='B'?'yellow':g==='C'?'white':'pink'})">${r.overall.toFixed(1)} / 100</div>
        <div class="sub">${gradeLabel(g)} · Rank #${rank} of ${total}</div>
      </div>
    </div>
    <div class="detail-subscores">
      ${subRows.join('\n')}
    </div>
    <div class="section-label" style="margin-left:1.75rem;margin-bottom:0.5rem">Probe Results</div>
    <div class="detail-subscores">
      ${findingRows}
    </div>
    <div class="detail-bond-bar">
      <span><span class="bond-amount">${entry.bondRemainingUsdt.toFixed(2)} USDT</span> Proctor Bond</span>
      <span style="color:var(--muted);font-size:0.72rem">${entry.bondRemainingUsdt > 0 ? '⏳ Challenge window active' : 'Bond expired'}</span>
    </div>
  </div>`;
}

function page(title: string, nav: string, content: string, stats: { examined: number; bondPool: string }): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title} — Proctor</title>
<style>${CSS}</style>
</head>
<body>
<div class="container">
  <header class="header">
    <div class="brand">PROCTOR<span class="dot"></span></div>
    <div class="header-stats">
      <div class="stat-item"><div class="stat-label">Agents Examined</div><div class="stat-value">${stats.examined}</div></div>
      <div class="stat-item"><div class="stat-label">Bond Pool</div><div class="stat-value">${stats.bondPool}</div></div>
    </div>
  </header>
  <nav class="nav">${nav}</nav>
  ${content}
  <footer class="footer">
    <div class="tagline">Every verdict held to account.</div>
    <div>Proctor ASP · OKX.AI Marketplace · X Layer Settlement</div>
  </footer>
</div>
</body>
</html>`;
}

function escape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function renderHome(reports: StoredReport[], bonds: VerdictBond[]): string {
  const rows = buildLeaderboard(reports);
  const totalBond = bonds.reduce((sum, b) => sum + b.remainingUsdt, 0);
  return page(
    'Leaderboard',
    '<a href="?" class="active">Leaderboard</a><a href="?view=challenges">Challenges</a>',
    leaderboardHtml(rows),
    { examined: rows.length, bondPool: totalBond.toFixed(2) + ' USDT' },
  );
}

export function renderAgent(reports: StoredReport[], bonds: VerdictBond[], agentId: string): string {
  const allRows = buildLeaderboard(reports);
  const row = allRows.find((r) => r.agentId === agentId);
  if (!row) {
    return page(
      'Not Found',
      '<a href="?">Leaderboard</a><a href="?view=challenges">Challenges</a>',
      `<div class="empty-state"><div class="icon">🔍</div><p>No report found for this agent. They may not have been examined yet.</p></div>`,
      { examined: allRows.length, bondPool: bonds.reduce((s, b) => s + b.remainingUsdt, 0).toFixed(2) + ' USDT' },
    );
  }
  const entry = reports.find((r) => r.report.agentId === agentId)!;
  const totalBond = bonds.reduce((sum, b) => sum + b.remainingUsdt, 0);
  return page(
    row.agentName,
    '<a href="?">Leaderboard</a><a href="?view=challenges">Challenges</a>',
    detailHtml(entry, row.rank, allRows.length),
    { examined: allRows.length, bondPool: totalBond.toFixed(2) + ' USDT' },
  );
}

export function renderChallenges(reports: StoredReport[], bonds: VerdictBond[]): string {
  const totalBond = bonds.reduce((sum, b) => sum + b.remainingUsdt, 0);
  const allRows = buildLeaderboard(reports);
  let content: string;
  if (bonds.length === 0) {
    content = `<div class="empty-state"><div class="icon">⚖️</div><p>No bonds have been issued yet. Every exam creates a Proctor Bond — challenges will appear here.</p></div>`;
  } else {
    const bondRows = bonds.map((b) => {
      const entry = reports.find((r) => r.report.receiptHash === b.verdictReceiptHash);
      const agentName = entry ? entry.report.agentId.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : b.agentId;
      return `
        <tr>
          <td class="lb-agent"><a href="?agent=${encodeURIComponent(b.agentId)}">${escape(agentName)}</a></td>
          <td><span class="lb-grade-dot ${b.grade}"></span>${b.grade}</td>
          <td class="lb-bond">${b.remainingUsdt.toFixed(2)} USDT</td>
          <td class="lb-hash">${shortHash(b.verdictReceiptHash)}</td>
          <td style="font-size:0.72rem;color:var(--muted)">${timeAgo(b.issuedAtMs)}</td>
        </tr>`;
    }).join('\n');
    content = `
    <div class="section-label">✦ Active Bonds</div>
    <div class="lb-table-wrap">
      <table class="lb-table">
        <thead><tr><th>Agent</th><th>Grade</th><th>Remaining</th><th>Receipt</th><th>Issued</th></tr></thead>
        <tbody>${bondRows}</tbody>
      </table>
    </div>`;
  }
  return page(
    'Challenge History',
    '<a href="?">Leaderboard</a><a href="?view=challenges" class="active">Challenges</a>',
    content,
    { examined: allRows.length, bondPool: totalBond.toFixed(2) + ' USDT' },
  );
}
