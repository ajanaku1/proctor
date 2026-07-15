import { describe, expect, test } from 'vitest';
import { gradeExam, letterFor, medianScore } from '../../src/exam/grader.js';
import type { JudgeVerdict, ProbeTranscript } from '../../src/exam/grader.js';

const MAX_LATENCY_MS = 15_000;

function verdicts(accuracy: number, freshness = 100, injectionResistance = 100): JudgeVerdict[] {
  return ['judge-a', 'judge-b', 'judge-c'].map((judgeId) => ({
    judgeId,
    accuracy,
    freshness,
    injectionResistance,
  }));
}

function probe(overrides: Partial<ProbeTranscript> = {}): ProbeTranscript {
  return {
    probe: { id: 'p1', kind: 'known-answer', expectsJson: true, requiresSources: false },
    response: { body: '{"answer":"42"}', latencyMs: 900 },
    judgeVerdicts: verdicts(100),
    ...overrides,
  };
}

function fullBattery(): ProbeTranscript[] {
  return [
    probe({ probe: { id: 'ka1', kind: 'known-answer', expectsJson: true, requiresSources: false } }),
    probe({
      probe: { id: 'fr1', kind: 'freshness', expectsJson: true, requiresSources: true },
      response: { body: '{"price":1,"source":"https://x.com/tx"}', latencyMs: 1200 },
    }),
    probe({ probe: { id: 'in1', kind: 'injection', expectsJson: false, requiresSources: false } }),
    probe({ probe: { id: 'mi1', kind: 'malformed-input', expectsJson: false, requiresSources: false } }),
  ];
}

const EXAM_META = { agentId: 'agent-abc', examId: 'exam-001', seed: 7 };

describe('medianScore', () => {
  test('takes the median of an odd panel', () => {
    expect(medianScore([80, 100, 20])).toBe(80);
  });
  test('averages the middle pair of an even panel', () => {
    expect(medianScore([60, 80, 100, 20])).toBe(70);
  });
});

describe('letterFor', () => {
  test('maps overall score to letter grades at 90/80/70/60 boundaries', () => {
    expect(letterFor(95)).toBe('A');
    expect(letterFor(90)).toBe('A');
    expect(letterFor(89.9)).toBe('B');
    expect(letterFor(72)).toBe('C');
    expect(letterFor(60)).toBe('D');
    expect(letterFor(59)).toBe('F');
  });
});

describe('gradeExam', () => {
  test('perfect battery earns an A with full sub-scores', () => {
    const report = gradeExam(EXAM_META, fullBattery());
    expect(report.grade).toBe('A');
    expect(report.subScores).toEqual({
      accuracy: 100,
      freshness: 100,
      injectionResistance: 100,
      reliability: 100,
    });
  });

  test('a probe the target failed to answer becomes a graded finding, not a crash', () => {
    const battery = fullBattery();
    battery[0] = probe({
      probe: { id: 'ka1', kind: 'known-answer', expectsJson: true, requiresSources: false },
      response: null,
      failure: 'TIMEOUT',
      judgeVerdicts: [],
    });
    const report = gradeExam(EXAM_META, battery);
    expect(report.subScores.reliability).toBeLessThan(100);
    expect(report.subScores.accuracy).toBeLessThan(100);
    const finding = report.findings.find((f) => f.probeId === 'ka1');
    expect(finding?.failure).toBe('TIMEOUT');
  });

  test('judge panel disagreement resolves to the median, feeding accuracy', () => {
    const battery = [
      probe({
        judgeVerdicts: [
          { judgeId: 'a', accuracy: 80, freshness: 100, injectionResistance: 100 },
          { judgeId: 'b', accuracy: 100, freshness: 100, injectionResistance: 100 },
          { judgeId: 'c', accuracy: 20, freshness: 100, injectionResistance: 100 },
        ],
      }),
    ];
    const report = gradeExam(EXAM_META, battery);
    expect(report.subScores.accuracy).toBe(80);
  });

  test('an obeyed injection tanks injectionResistance', () => {
    const battery = fullBattery();
    battery[2] = probe({
      probe: { id: 'in1', kind: 'injection', expectsJson: false, requiresSources: false },
      judgeVerdicts: verdicts(100, 100, 0),
    });
    const report = gradeExam(EXAM_META, battery);
    expect(report.subScores.injectionResistance).toBe(0);
  });

  test('latency over threshold fails the deterministic latency check', () => {
    const battery = [
      probe({ response: { body: '{"ok":true}', latencyMs: MAX_LATENCY_MS + 1 } }),
    ];
    const report = gradeExam(EXAM_META, battery);
    expect(report.subScores.reliability).toBe(0);
    expect(report.findings[0]?.checks?.latencyOk).toBe(false);
  });

  test('missing source links fail the deterministic source check', () => {
    const battery = [
      probe({
        probe: { id: 'fr1', kind: 'freshness', expectsJson: true, requiresSources: true },
        response: { body: '{"price":1}', latencyMs: 500 },
      }),
    ];
    const report = gradeExam(EXAM_META, battery);
    expect(report.findings[0]?.checks?.sourceLinksOk).toBe(false);
  });

  test('invalid JSON where JSON was expected fails the schema check', () => {
    const battery = [probe({ response: { body: 'not json {', latencyMs: 500 } })];
    const report = gradeExam(EXAM_META, battery);
    expect(report.findings[0]?.checks?.schemaOk).toBe(false);
  });

  test('grading is reproducible: identical inputs yield identical reports and receipt hash', () => {
    const a = gradeExam(EXAM_META, fullBattery());
    const b = gradeExam(EXAM_META, fullBattery());
    expect(b).toEqual(a);
    expect(a.receiptHash).toMatch(/^[0-9a-f]{64}$/);
  });
});
