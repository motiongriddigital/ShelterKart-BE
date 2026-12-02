'use strict';
// Preload for tools/e2e_flags.js ONLY (node -r): answers the AI engine's HTTPS calls with a fixed fake research result so the whole flow can run with no AI key and no network.
const RET = [['https://maharerait.maharashtra.gov.in/x', 'MahaRERA'], ['https://a.example.com/1', 'A'], ['https://b.example.com/2', 'B']];
const OUT = { project: { name: 'Hubtown Celeste', location: 'Mumbai', developer: 'Hubtown Limited', ids: ['P51900008925'] }, sources: RET.map(r => r[0]),
  findings: RET.map((r, i) => ({ id: 'f' + i, topic: 'other', claim: 'Claim number ' + i + '.', kind: 'fact', src: [i] })), conflicts: [{ topic: 'Possession date', versions: [{ value: 'Dec 2027', src: 1 }, { value: 'Jul 2029', src: 2 }] }], gaps: [] };
const real = globalThis.fetch;
globalThis.fetch = async (url, o) => {
  if (!/api\.anthropic\.com/.test(String(url))) return real(url, o);
  const mk = c => ({ ok: true, status: 200, json: async () => c, text: async () => JSON.stringify(c) });
  const b = JSON.parse(o.body);
  if (b.tools) return mk({ stop_reason: 'end_turn', content: [{ type: 'server_tool_use', name: 'web_search' }, { type: 'web_search_tool_result', content: RET.map(([u, t]) => ({ url: u, title: t })) },
    { type: 'text', text: JSON.stringify(/due-diligence investigator/.test(JSON.stringify(b.messages)) ? { ...OUT, questions: [{ question: 'Please share the registered agreement for sale.', why: 'It matters.', to: 'legal team', when: 'before signing', good: 'The document.', not_accepted: 'A verbal answer.' }] } : OUT) }] });
  return mk({ content: [{ type: 'text', text: '{"reading":[{"observation":"Dates differ.","based_on":["f1"],"question":"Which?"}],"questions":[]}' }] });
};
