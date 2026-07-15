// Smoke-test the judge panel via Anthropic Messages API.
// Set JUDGE_API_KEY or ANTHROPIC_API_KEY in the environment.

const url = process.env.JUDGE_API_URL || 'https://api.anthropic.com/v1/messages';
const key = process.env.JUDGE_API_KEY || process.env.ANTHROPIC_API_KEY || '';
if (!key) { console.log('NO_KEY'); process.exit(1); }

const model = process.env.JUDGE_MODELS?.split(',')[0]?.trim() || 'claude-sonnet-4-20250514';

fetch(url, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-api-key': key,
    'anthropic-version': '2023-06-01',
  },
  body: JSON.stringify({
    model,
    max_tokens: 50,
    system: 'Reply with ONLY the word JUDGE_OK and nothing else.',
    messages: [{ role: 'user', content: 'Confirm you are working.' }],
  }),
})
  .then((r) => r.json())
  .then((d) => {
    const text = d.content?.find((b) => b.type === 'text')?.text || '';
    console.log('JUDGE_PANEL:', text.includes('JUDGE_OK') ? 'WORKING' : 'UNEXPECTED: ' + text.slice(0, 100));
  })
  .catch((e) => console.log('JUDGE_PANEL: ERROR -', e.message));
