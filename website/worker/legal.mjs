import content from '../../docs/legal/content.json' with { type: 'json' };

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const paths = { '/privacy': 'privacy', '/terms': 'terms', '/delete-account': 'delete-account', '/support': 'support' };
export function legalResponse(request, env) {
  const key = paths[new URL(request.url).pathname.replace(/\/$/, '')];
  if (!key) return null;
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } });
  const operator = env.LEGAL_OPERATOR_NAME?.trim() ?? '', contact = env.LEGAL_CONTACT_EMAIL?.trim() ?? '', date = env.LEGAL_EFFECTIVE_DATE?.trim() ?? '';
  const country = env.LEGAL_OPERATOR_COUNTRY?.trim().toUpperCase() || 'GB';
  const minimumAge = Number(env.LEGAL_MINIMUM_AGE ?? 16);
  const dateValid = /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
  const approved = Boolean(operator && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(contact) && /^[A-Z]{2}$/.test(country) && Number.isInteger(minimumAge) && minimumAge >= 16 && minimumAge <= 18 && dateValid && env.LEGAL_APPROVED_VERSION === content.version);
  const doc = content.documents[key];
  const requestLink = key === 'delete-account' ? `mailto:${encodeURIComponent(contact)}?subject=${encodeURIComponent('Pulse account deletion request')}` : `mailto:${encodeURIComponent(contact)}`;
  const body = approved
    ? `<p class="meta">Operator: ${escape(operator)} (${escape(country)}) · Effective ${escape(date)} · Version ${escape(content.version)}</p><p>${escape(doc.summary)}</p>${doc.sections.map(section => `<section><h2>${escape(section.heading)}</h2><p>${escape(section.body.replaceAll('{{ minimumAge }}', String(minimumAge)))}</p></section>`).join('')}<p><a class="contact" href="${escape(requestLink)}">${key === 'delete-account' ? 'Request account deletion' : 'Contact Pulse support'}</a></p><p>Support: <a href="mailto:${escape(contact)}">${escape(contact)}</a></p>`
    : '<p>These disclosures are awaiting operator review and publication. This page is not yet an approved public policy or an active deletion-request service. Please return after the operator has configured the verified support contact and approved this version.</p>';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(doc.title)} — Pulse</title><meta name="robots" content="${approved ? 'index,follow' : 'noindex,nofollow'}"><style>body{font:1rem/1.7 system-ui,sans-serif;background:#f7f6f2;color:#25362d;margin:0}main{max-width:780px;margin:0 auto;padding:36px 24px}a{color:#254c39;text-underline-offset:4px}nav{display:flex;flex-wrap:wrap;gap:18px;margin:24px 0}h1{font:2.7rem/1.15 Georgia,serif}h2{font:1.55rem/1.3 Georgia,serif;margin-top:32px}.meta{font-size:.85rem;color:#536156}.contact{display:inline-block;border:1px solid;padding:12px 18px;border-radius:8px}a:focus-visible{outline:3px solid #315fc7;outline-offset:4px}@media(prefers-color-scheme:dark){body{background:#18231e;color:#edf1e8}a{color:#c5dfb1}.meta{color:#c5cfbf}}</style></head><body><main><a href="/">← Pulse home</a><h1>${escape(doc.title)}</h1>${body}<nav aria-label="Policies"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/delete-account">Delete account</a><a href="/support">Support</a></nav></main></body></html>`;
  return new Response(request.method === 'HEAD' ? null : html, { status: approved ? 200 : 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': approved ? 'all' : 'noindex' } });
}
