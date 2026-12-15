// Talks to the lms-league-data Supabase edge function. The footballdata.io key lives there, never here.
// Build-time settings (Render > Environment, or .env.local for `npm run dev`):
//   VITE_SUPABASE_URL       e.g. https://xxxx.supabase.co
//   VITE_SUPABASE_ANON_KEY  the project's publishable (anon) key. It's public by design.
const URL_ = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const configured = !!(URL_ && KEY);

async function call(body) {
  if (!configured) throw new Error('Live data is not set up yet.');
  const res = await fetch(`${URL_.replace(/\/$/, '')}/functions/v1/lms-league-data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: `Bearer ${KEY}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `Live data unavailable (${res.status}).`);
  return data;
}

export const getLeagues = () => call({ action: 'leagues' }).then((d) => d.leagues || []);
export const search = (q) => call({ action: 'search', q });
/** kind: 'results' | 'fixtures'; target: { league: id } or { team: id } */
export const getMatches = (kind, target) => call({ action: 'matches', kind, ...target });
