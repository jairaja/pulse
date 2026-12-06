const endpoint = process.env.PULSE_DELETION_ENDPOINT;
const secret = process.env.ACCOUNT_DELETION_WORKER_SECRET;
let url;
try { url = new URL(endpoint); } catch { throw new Error('Configure the deletion endpoint in this GitHub environment.'); }
if (url.protocol !== 'https:' || !url.hostname.endsWith('.supabase.co') || url.pathname !== '/functions/v1/account-deletion'
  || url.search || url.hash || url.username || url.password || !secret || secret.length < 32) {
  throw new Error('Configure a hosted Supabase deletion endpoint and its server-only worker secret.');
}
const response = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(25000),
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` }, body: JSON.stringify({ operation: 'process' }) });
if (!response.ok) throw new Error(`Account deletion worker failed (${response.status}); inspect its safe health state.`);
const data = await response.json();
for (const key of ['processed', 'completed', 'pending']) if (!Number.isInteger(data?.[key]) || data[key] < 0 || data[key] > 10) throw new Error('Invalid deletion-worker count response.');
if (data.completed + data.pending !== data.processed) throw new Error('Inconsistent deletion-worker counts.');
console.log(JSON.stringify({ processed: data.processed, completed: data.completed, pending: data.pending }));
if (data.pending) throw new Error('Some deletions need another retry; investigate sustained failures.');
