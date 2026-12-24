const endpoint = process.env.PULSE_MODERATION_ENDPOINT;
const secret = process.env.MODERATION_WORKER_SECRET;
let url;
try { url = new URL(endpoint); } catch { throw new Error('Configure the moderation endpoint in this GitHub environment.'); }
if (url.protocol !== 'https:' || !url.hostname.endsWith('.supabase.co') || url.pathname !== '/functions/v1/moderate-submissions'
  || url.search || url.hash || url.username || url.password || !secret || secret.length < 32) {
  throw new Error('Configure a hosted Supabase moderation endpoint and its server-only worker secret.');
}
const response = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` }, body: JSON.stringify({ operation: 'process' }) });
if (!response.ok) throw new Error(`Moderation worker failed (${response.status}); inspect its safe health state.`);
const data = await response.json();
for (const key of ['processed', 'published']) if (!Number.isInteger(data?.[key]) || data[key] < 0 || data[key] > 10) throw new Error('Invalid moderation-worker count response.');
console.log(JSON.stringify({ processed: data.processed, published: data.published }));
