// Live fixtures and results for English leagues (National League and above) from footballdata.io.
// The API key stays here on the server and never ships in the app. Secret: FOOTBALLDATA_API_KEY.
//
// POST JSON, one of:
//   { action: 'leagues' }                                   -> { leagues: [{ id, name }] }
//   { action: 'search', q }                                 -> { leagues: [...], teams: [{ id, name, league, leagueId }] }
//   { action: 'matches', kind: 'results'|'fixtures', league?: id, team?: id }
//                                                           -> { matches: [Match], updated }
//
// LMS has no sign-in yet, so anyone with the site can call this. To protect the plan's monthly quota, callers can only
// ask for leagues and teams from our own index (no free-form dates or ids), and every answer is cached in
// `league_cache`: at most one footballdata.io call per league or team every MATCHES_TTL, however many people search.
// Deploy with "Verify JWT" off.
import { createClient } from 'npm:@supabase/supabase-js@2';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const API = 'https://footballdata.io/api/v1';
const INDEX_TTL = 24 * 60 * 60 * 1000;
const MATCHES_TTL = 15 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
// Cups and other competitions aren't leagues.
const NOT_A_LEAGUE = /cup|trophy|shield|play-?off|women|u\d\d|youth|reserve/i;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// deno-lint-ignore no-explicit-any
type Any = any;

async function api(path: string): Promise<Any> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${Deno.env.get('FOOTBALLDATA_API_KEY')}` } });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.success === false) throw new Error(`footballdata.io ${path}: ${body?.error?.code ?? res.status}`);
  return body.data;
}

/** A cached answer if it's fresh enough, else `load()` and remember it. A stale copy beats nothing if the API fails. */
async function cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const { data: row } = await admin.from('league_cache').select('data, fetched_at').eq('key', key).maybeSingle();
  if (row && Date.now() - new Date(row.fetched_at).getTime() < ttl) return row.data as T;
  try {
    const data = await load();
    await admin.from('league_cache').upsert({ key, data, fetched_at: new Date().toISOString() });
    return data;
  } catch (e) {
    if (row) return row.data as T;
    throw e;
  }
}

const list = (d: Any): Any[] => (Array.isArray(d) ? d : d?.matches ?? d?.teams ?? d?.leagues ?? []);

type League = { id: number; name: string; season: number | null };
type Team = { id: number; name: string; leagueId: number; league: string };
type Index = { leagues: League[]; teams: Team[] };

/** Every English league our plan covers (the plan decides which) and their teams. */
function index(): Promise<Index> {
  return cached('lms:index:england', INDEX_TTL, async () => {
    const leagues: League[] = [];
    const teams: Team[] = [];
    for (const l of list(await api('/countries/England/leagues?limit=100'))) {
      const name = unescape(l.competition_name || l.league_name || l.name || '');
      if (!l.league_id || NOT_A_LEAGUE.test(name)) {
        console.log(`not a league: ${name} (${l.league_id})`);
        continue;
      }
      const season = l.seasons_summary?.current_season_id ?? null;
      try {
        const data = await api(`/leagues/${l.league_id}/teams?limit=100${season ? `&season_id=${season}` : ''}`);
        const before = teams.length;
        for (const t of list(data)) {
          const id = Number(t.team_id ?? t.id);
          if (id) teams.push({ id, name: unescape(t.team_name ?? t.name), leagueId: Number(l.league_id), league: name });
        }
        if (teams.length > before) leagues.push({ id: Number(l.league_id), name, season });
      } catch (e) {
        // Usually not on our plan: leave it out, but say so in the function's logs.
        console.warn(`skipped ${name} (${l.league_id}): ${(e as Error).message}`);
      }
    }
    // Don't cache an empty list for a day (wrong key, plan not active yet): try again on the next call.
    if (!leagues.length) throw new Error('footballdata.io: no English leagues readable with this key');
    return { leagues, teams };
  });
}

function matchDate(m: Any): Date | null {
  if (m.date_unix) return new Date(Number(m.date_unix) * 1000);
  if (m.match_date) {
    // Without a zone it's taken as UTC.
    const s = String(m.match_date);
    const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.replace(' ', 'T')}Z`);
    return isNaN(+d) ? null : d;
  }
  return null;
}

// Names arrive HTML-escaped ("Brighton &amp; Hove Albion").
const unescape = (s: unknown) =>
  String(s ?? '').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const goals = (x: unknown) => (x === null || x === undefined || x === '' || isNaN(Number(x)) ? null : Number(x));
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const done = (m: Any) => String(m.status).toLowerCase() === 'complete';

/** Results (newest first) or fixtures (soonest first) for one league or one team, trimmed for the app. */
async function matches(kind: 'results' | 'fixtures', league: League | null, team: Team | null) {
  const key = `lms:${kind}:${team ? `team:${team.id}` : `league:${league!.id}`}`;
  return cached(key, MATCHES_TTL, async () => {
    const lg = league ?? null;
    const now = new Date();
    const p = new URLSearchParams({ limit: '100' });
    if (team) {
      // A team's whole season in its league: under 50 games, one page.
      p.set('league_id', String(team.leagueId));
      const season = (await index()).leagues.find((l) => l.id === team.leagueId)?.season;
      if (season) p.set('season_id', String(season));
    } else {
      // A whole league: the last five weeks of results, or the next five weeks of fixtures.
      if (lg!.season) p.set('season_id', String(lg!.season));
      if (kind === 'results') p.set('from', ymd(new Date(+now - 35 * DAY))), p.set('to', ymd(now));
      else p.set('from', ymd(now)), p.set('to', ymd(new Date(+now + 35 * DAY)));
    }
    const path = team ? `/teams/${team.id}/matches?${p}` : `/leagues/${lg!.id}/matches?${p}`;
    const dated = list(await api(path))
      .map((m) => ({ m, d: matchDate(m) }))
      .filter((x): x is { m: Any; d: Date } => !!x.d);
    const picked =
      kind === 'results'
        ? dated.filter(({ m }) => done(m)).sort((a, b) => +b.d - +a.d)
        : dated.filter(({ m, d }) => !done(m) && +d > Date.now() - 3 * 60 * 60 * 1000).sort((a, b) => +a.d - +b.d);
    return {
      updated: now.toISOString(),
      matches: picked.slice(0, 60).map(({ m, d }) => ({
        id: m.match_id ?? m.id,
        kickoff: d.toISOString(),
        status: String(m.status ?? ''),
        league: unescape(m.league?.competition_name || m.league?.name || team?.league || lg?.name || ''),
        home: unescape(m.home_team?.team_name ?? m.home_team?.name ?? 'TBC'),
        away: unescape(m.away_team?.team_name ?? m.away_team?.name ?? 'TBC'),
        // Unplayed games come back as 0-0: no score until it's played.
        homeGoals: done(m) ? goals(m.score?.home) : null,
        awayGoals: done(m) ? goals(m.score?.away) : null,
      })),
    };
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const idx = await index();
    if (body?.action === 'leagues') return json({ leagues: idx.leagues.map(({ id, name }) => ({ id, name })) });
    if (body?.action === 'search') {
      const q = String(body.q ?? '').trim().toLowerCase().slice(0, 60);
      if (q.length < 2) return json({ leagues: [], teams: [] });
      return json({
        leagues: idx.leagues.filter((l) => l.name.toLowerCase().includes(q)).map(({ id, name }) => ({ id, name })),
        teams: idx.teams.filter((t) => t.name.toLowerCase().includes(q)).slice(0, 25),
      });
    }
    if (body?.action === 'matches') {
      const kind = body.kind === 'fixtures' ? 'fixtures' : 'results';
      const team = body.team != null ? idx.teams.find((t) => t.id === Number(body.team)) ?? null : null;
      const league = team ? null : idx.leagues.find((l) => l.id === Number(body.league)) ?? null;
      if (!team && !league) return json({ error: 'Pick a league or team from search.' }, 400);
      return json(await matches(kind, league, team));
    }
    return json({ error: 'Unknown action.' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Couldn't load league data." }, 502);
  }
});
