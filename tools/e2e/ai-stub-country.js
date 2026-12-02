'use strict';
// Preload for the sandbox run ONLY (node -r): answers the AI engine's HTTPS calls from a small catalogue of fictional projects in several countries, so the country
// search can be driven end to end with no AI key. The engine here is deliberately NON-compliant: it returns the project it knows wherever it is, whatever country the
// prompt asked for, so the server's own country check is what is being tested. Not for production.
const CAT = [
  { name: 'Canary Wharf Riverside', developer: 'Riverside Homes Ltd', location: 'Canary Wharf, London', country: 'GB', url: 'https://www.gov.uk/project/riverside' },
  { name: 'Hubtown Celeste', developer: 'Hubtown Limited', location: 'Worli, Mumbai', country: 'IN', url: 'https://maharera.maharashtra.gov.in/project/P51900008925', ids: ['P51900008925'] },
  { name: 'Hudson Yards Residences', developer: 'Related Companies', location: 'Hudson Yards, New York', country: 'US', url: 'https://www.nyc.gov/project/hudson' },
  { name: 'Palm Jumeirah Residences', developer: 'Nakheel', location: 'Palm Jumeirah, Dubai', country: 'AE', url: 'https://dubailand.gov.ae/project/palm' },
];
const real = globalThis.fetch;
globalThis.fetch = async (url, o) => {
  if (!/api\.anthropic\.com/.test(String(url))) return real(url, o);
  const mk = x => ({ ok: true, status: 200, json: async () => x, text: async () => JSON.stringify(x) }), b = JSON.parse(o.body);
  if (!b.tools) return mk({ content: [{ type: 'text', text: '{"reading":[],"questions":[]}' }] });
  const text = typeof b.messages[0].content === 'string' ? b.messages[0].content : JSON.stringify(b.messages[0].content);
  const block = (obj, urls) => mk({ stop_reason: 'end_turn', content: [{ type: 'server_tool_use', name: 'web_search' }, { type: 'web_search_tool_result', content: urls.map(u => ({ url: u, title: 'page' })) }, { type: 'text', text: JSON.stringify(obj) }] });
  const q = [{ question: 'Which company signs my agreement?', to: 'legal team', when: 'before booking' }];
  const dev = /Developer \(confirmed by the buyer\): ([^,.\n]+)/.exec(text);
  if (dev) { const name = dev[1].trim(); return block({ project: { name: name + ' Flagship', location: 'Gurugram', country: 'IN', promoter_legal_name: name }, facts: [{ area: 'record', field: 'promoter', value: name, claim: name + ' is a registered promoter.', sources: ['https://haryanarera.gov.in/promoter'] }], questions: q }, ['https://haryanarera.gov.in/promoter']); }
  const prop = (/Property: ([^\n]+)/.exec(text) || [])[1] || '', hit = CAT.find(p => prop.toLowerCase().includes(p.name.toLowerCase().split(' ')[0]));
  if (!hit) return block({ facts: [], questions: [] }, []);
  return block({ project: { name: hit.name, location: hit.location, country: hit.country, promoter_legal_name: hit.developer, registration_ids: hit.ids || [] }, facts: [{ area: 'record', field: 'registration', value: 'registered', claim: 'The project is registered.', sources: [hit.url] }], questions: q }, [hit.url]);
};
