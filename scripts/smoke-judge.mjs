const url = process.env.JUDGE_API_URL || 'https://api.x.ai/v1/chat/completions';
const key = process.env.JUDGE_API_KEY || process.env.XAI_API_KEY || '';
if (!key) { console.log('NO_KEY'); process.exit(1); }
fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
  body: JSON.stringify({ model: 'grok-3-mini', temperature: 0, max_tokens: 50, messages: [{ role: 'user', content: 'Say "JUDGE_OK" and nothing else.' }] })
}).then(r => r.json()).then(d => {
  const c = d.choices?.[0]?.message?.content || '';
  console.log('JUDGE_PANEL:', c.includes('JUDGE_OK') ? 'WORKING' : 'UNEXPECTED: ' + c.slice(0, 100));
}).catch(e => console.log('JUDGE_PANEL: ERROR -', e.message));
