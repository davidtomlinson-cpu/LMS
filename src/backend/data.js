// Accounts and game data, from the LMS Supabase project.
// Build-time settings (Render > Environment, or .env.local for `npm run dev`), the same two as live fixtures:
//   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
// Row level security on the database decides what each player can see; the lms_* functions check the rules
// (deadlines, one team once, still alive) on the server. See supabase/migrations/.
import { createClient } from '@supabase/supabase-js';
import { teamForm } from '../live/form.js';

const URL_ = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const configured = !!(URL_ && KEY);
export const sb = configured ? createClient(URL_, KEY) : null;

/** Turn a Supabase error into a sentence for a toast. Our own functions raise plain-English messages. */
export const message = (e) => (e && (e.message || e.error_description)) || 'Something went wrong. Try again.';
const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

/** Ask the edge function to pull the latest fixtures and results (and settle finished gameweeks). Cheap: cached. */
export async function syncGameweeks() {
  if (!configured) return;
  await fetch(`${URL_.replace(/\/$/, '')}/functions/v1/lms-league-data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ action: 'sync' }),
  }).catch(() => {});
}

/** Your profile, made on first sign-in from the name given at sign-up. */
export async function ensureProfile(user) {
  const have = must(await sb.from('profiles').select('id, display_name').eq('id', user.id).maybeSingle());
  if (have) return have;
  const name = (user.user_metadata?.display_name || user.email.split('@')[0]).trim().slice(0, 40);
  return must(await sb.from('profiles').insert({ id: user.id, display_name: name }).select('id, display_name').single());
}

const uk = (iso, opts) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...opts }).format(new Date(iso));
export const shortTime = (iso) => `${uk(iso, { weekday: 'short' })} ${uk(iso, { hour: '2-digit', minute: '2-digit', hour12: false })}`;
export const dayName = (iso) => uk(iso, { weekday: 'long', day: 'numeric', month: 'long' });
export const clock = (iso) => uk(iso, { hour: '2-digit', minute: '2-digit', hour12: false });

const verb = { D: 'drew', L: 'lost' };
const why = (p) => (p.result === 'X' ? (p.source === 'wheel' ? 'penalty wheel' : 'no pick') : `${p.team} ${verb[p.result]}`);

/**
 * Everything the game screens need, in the shapes the generated Game component already uses for its demo data,
 * so the design's screens work unchanged.
 */
export async function loadGame(uid) {
  const now = Date.now();
  const [gws, rows, picks, spins, charges, payouts] = await Promise.all([
    sb.from('gameweeks').select('id, season, number, deadline, settled_at').order('season').order('number').then(must),
    sb.from('league_members')
      .select('league_id, user_id, lives_lost, out_gameweek_id, joined_at, profiles(display_name), leagues(id, code, name, format, lives, fee, pot, status, admin_id, start_gameweek_id, created_at, pay_name, pay_sort_code, pay_account, pay_link)')
      .then(must),
    sb.from('picks').select('league_id, user_id, gameweek_id, fixture_id, team, result, source').then(must),
    sb.from('wheel_spins').select('league_id, gameweek_id, user_id, kind, reason, notified_at, outcome, label, detail, team, spun_at').order('notified_at', { ascending: false }).then(must),
    sb.from('league_charges').select('id, league_id, user_id, kind, amount, reason, created_at, claimed_at, confirmed_at').order('created_at').then(must),
    sb.from('league_payouts').select('league_id, user_id, amount, sent_at, queried_at, received_at').then(must),
  ]);
  const gwById = Object.fromEntries(gws.map((g) => [g.id, g]));
  const openGw = gws.find((g) => +new Date(g.deadline) > now) || null;
  // The gameweek the penalty wheel is for: deadline passed, results not settled yet.
  const wheelGw = [...gws].reverse().find((g) => +new Date(g.deadline) <= now && !g.settled_at) || null;
  const fixtures = openGw
    ? must(await sb.from('fixtures').select('id, kickoff, home, away').eq('gameweek_id', openGw.id).order('kickoff'))
    : [];
  // This season's results, for each team's form. The game still works without them, so a failure here isn't fatal.
  const results = openGw
    ? await sb.from('fixtures').select('kickoff, home, away, home_goals, away_goals')
      .in('gameweek_id', gws.filter((g) => g.season === openGw.season).map((g) => g.id)).not('home_goals', 'is', null)
      .then(must).catch((e) => (console.warn('form:', message(e)), []))
    : [];
  const fxById = Object.fromEntries(fixtures.map((f) => [f.id, f]));
  const fxLabel = (f) => `${f.home} v ${f.away} · ${shortTime(f.kickoff)}`;
  const gwNum = (p) => gwById[p.gameweek_id]?.number ?? 0;

  const mine = rows.filter((r) => r.user_id === uid).sort((a, b) => a.leagues.created_at.localeCompare(b.leagues.created_at));
  const myPicks = {};
  const leagues = mine.map(({ leagues: lg }) => {
    const start = gwById[lg.start_gameweek_id];
    const started = !openGw || openGw.season !== start.season || openGw.number >= start.number;
    const members = rows.filter((r) => r.league_id === lg.id);
    const lp = picks.filter((p) => p.league_id === lg.id);
    const finished = lg.status === 'finished';

    const note = (m) => {
      const mp = lp.filter((p) => p.user_id === m.user_id && p.result).sort((a, b) => gwNum(a) - gwNum(b));
      const bad = [...mp].reverse().find((p) => 'DLX'.includes(p.result));
      const left = lg.lives - m.lives_lost;
      if (left <= 0) return bad ? `Out GW${gwNum(bad)} · ${why(bad)}` : 'Out';
      if (finished) return 'Winner';
      if (m.lives_lost > 0 && bad) return left === 1 && lg.lives > 1 ? `Last life · lost one GW${gwNum(bad)}` : `Lost a life GW${gwNum(bad)} · ${why(bad)}`;
      if (mp.length) return `Last pick ${mp[mp.length - 1].team}`;
      return started ? 'Still in' : 'Joined';
    };

    const me = members.find((m) => m.user_id === uid);
    const meUsed = lp
      .filter((p) => p.user_id === uid && p.team && (!openGw || p.gameweek_id !== openGw.id))
      .sort((a, b) => gwNum(a) - gwNum(b))
      .map((p) => p.team);
    const open = openGw && lp.find((p) => p.user_id === uid && p.gameweek_id === openGw.id && p.team);
    if (open) {
      const f = fxById[open.fixture_id];
      myPicks[lg.code] = { name: open.team, fixture: f ? fxLabel(f) : '', fixtureId: open.fixture_id };
    }
    // Penalty wheel. Cases: still alive, no pick for the wheel gameweek, not spun yet. Only the admin acts on them.
    const nameOf = (id) => members.find((m) => m.user_id === id)?.profiles?.display_name || 'Player';
    const ls = spins.filter((x) => x.league_id === lg.id);
    const cases = [];
    if (wheelGw && wheelGw.season === start.season && wheelGw.number >= start.number && !finished) {
      for (const m of members) {
        if (m.lives_lost >= lg.lives || lp.some((p) => p.user_id === m.user_id && p.gameweek_id === wheelGw.id)) continue;
        const sp = ls.find((x) => x.kind !== 'admin' && x.user_id === m.user_id && x.gameweek_id === wheelGw.id);
        if (sp?.spun_at) continue;
        cases.push({ uid: m.user_id, name: nameOf(m.user_id), reason: `Missed GW${wheelGw.number} pick`, notified: !!sp, gw: wheelGw.number, kind: 'missed' });
      }
    }
    const log = ls.filter((x) => x.spun_at).map((x) => ({ name: nameOf(x.user_id), reason: x.reason, label: x.label, detail: x.detail }));
    // The league's penalty wheel board: every spin, newest first.
    const board = ls.filter((x) => x.spun_at).sort((a, b) => b.spun_at.localeCompare(a.spun_at))
      .map((x) => ({ name: nameOf(x.user_id), gw: gwById[x.gameweek_id]?.number, reason: x.reason, label: x.label, detail: x.detail, outcome: x.outcome, at: x.spun_at, mine: x.user_id === uid }));
    // A spin the admin sent this player (any reason, any time), waiting to be spun.
    const myPenalty = ls.find((x) => x.kind === 'admin' && x.user_id === uid && !x.spun_at);
    const myCase = cases.find((c) => c.uid === uid)
      || (myPenalty && !(me.lives_lost >= lg.lives) ? { uid, reason: myPenalty.reason, notified: true, gw: openGw?.number, kind: 'admin' } : null);
    const fines = 5 * ls.filter((x) => x.outcome === 3).length;

    const adminName = members.find((m) => m.user_id === lg.admin_id)?.profiles?.display_name || '';
    const round = finished
      ? 'Finished'
      : !started
        ? `Entries open · starts GW${start.number}`
        : openGw
          ? `Round ${openGw.number - start.number + 1} · GW${openGw.number}`
          : 'Waiting for fixtures';
    const money = leagueMoney(lg, members, uid, charges.filter((c) => c.league_id === lg.id), payouts.filter((x) => x.league_id === lg.id));
    return {
      id: lg.id, code: lg.code, name: lg.name, format: lg.format, adminName, fee: lg.fee, lives: lg.lives, pot: lg.pot,
      start: `GW${start.number}`, startNum: start.number, started, round, status: lg.status,
      admin: lg.admin_id === uid, paid: !money.entryLocked, money, log, fines, cases, board, myCase,
      meLost: me.lives_lost, meNote: note(me), meOut: me.lives_lost >= lg.lives,
      // Everyone still in, you included: the admin can send any of them a spin code.
      alive: members.filter((m) => m.lives_lost < lg.lives)
        .map((m) => ({ uid: m.user_id, name: m.profiles?.display_name || 'Player', isMe: m.user_id === uid })),
      roster: members.filter((m) => m.user_id !== uid)
        .map((m) => ({ uid: m.user_id, name: m.profiles?.display_name || 'Player', lost: m.lives_lost, note: note(m) })),
      players: members.length, meUsed,
      // Picks this player can see: their own, and everyone's once a deadline has passed.
      picks: lp.map((p) => ({ ...p, gw: gwNum(p) })),
    };
  });

  // Gameweeks you can still start a new league in (deadline not passed).
  const upcoming = gws.filter((g) => +new Date(g.deadline) > now).slice(0, 3);
  return { openGw, wheelGw, fixtures, form: teamForm(results), leagues, myPicks, upcoming };
}

export const lookupLeague = async (code) =>
  (must(await sb.rpc('lms_lookup_league', { p_code: code })) || [])[0] || null;

export const createLeague = async ({ name, format, lives, fee, pot, startGameweek }) =>
  must(await sb.rpc('lms_create_league', {
    p_name: name, p_format: format, p_lives: lives, p_fee: fee, p_pot: pot, p_start_gameweek: startGameweek,
  }));

export const joinLeague = async (code) => must(await sb.rpc('lms_join_league', { p_code: code }));

export const makePick = async (leagueId, fixtureId, team) =>
  must(await sb.rpc('lms_make_pick', { p_league: leagueId, p_fixture: fixtureId, p_team: team }));

// Penalty wheel: the admin sends a spin code, the player spins with it. The server picks and saves the outcome.
export const wheelSendCode = async (leagueId, userId) =>
  must(await sb.rpc('lms_wheel_send_code', { p_league: leagueId, p_user: userId }));

/** Admin only: { [userId]: code } for codes sent and not used yet. */
export const wheelCodes = async (leagueId) =>
  Object.fromEntries((must(await sb.rpc('lms_wheel_codes', { p_league: leagueId })) || []).map((r) => [r.user_id, r.code]));

// Admin: send any player still in a spin code, any time. Applies to the gameweek open for picks when they spin.
export const wheelSendPenalty = async (leagueId, userId, reason) =>
  must(await sb.rpc('lms_wheel_send_penalty', { p_league: leagueId, p_user: userId, p_reason: reason || null }));

// Admin: every unused code, both kinds: { missed: { uid: code }, admin: { uid: { code, reason } } }.
export const wheelPending = async (leagueId) => {
  const out = { missed: {}, admin: {} };
  for (const r of must(await sb.rpc('lms_wheel_pending', { p_league: leagueId })) || []) {
    if (r.kind === 'admin') out.admin[r.user_id] = { code: r.code, reason: r.reason };
    else out.missed[r.user_id] = r.code;
  }
  return out;
};

/** Returns the spin: { outcome 0-4, label, detail, team }. */
export const wheelSpinCode = async (code) => must(await sb.rpc('lms_wheel_spin_code', { p_code: code }));

// ---------------------------------------------------------------- league money (entry fees, fines, the payout)
// Amounts are in pence. The money moves by bank transfer; the app keeps the books. See
// supabase/migrations/20261221220000_league_money.sql for the rules.

export const gbp = (p) => `£${(p / 100).toFixed(p % 100 ? 2 : 0)}`;

function leagueMoney(lg, members, uid, charges, payouts) {
  const nameOf = (id) => members.find((m) => m.user_id === id)?.profiles?.display_name || 'Player';
  const details = { name: lg.pay_name || '', sortCode: lg.pay_sort_code || '', account: lg.pay_account || '', link: lg.pay_link || '' };
  const ready = !!(details.account || details.link);
  const sum = (xs) => xs.reduce((a, c) => a + c.amount, 0);
  const owing = (c) => !c.confirmed_at;
  // One row per player: what they owe, whether they've said they've paid.
  const players = members.map((m) => {
    const mine = charges.filter((c) => c.user_id === m.user_id);
    const open = mine.filter(owing);
    return {
      uid: m.user_id, name: nameOf(m.user_id), isMe: m.user_id === uid, isAdmin: m.user_id === lg.admin_id,
      alive: m.lives_lost < lg.lives, outGw: m.out_gameweek_id, charges: mine,
      owed: sum(open), claimed: open.length > 0 && open.every((c) => c.claimed_at),
      claimedAt: open.map((c) => c.claimed_at).filter(Boolean).sort().pop() || null,
      paid: sum(mine.filter((c) => c.confirmed_at)),
    };
  });
  const me = players.find((p) => p.isMe);
  const myEntry = me?.charges.find((c) => c.kind === 'entry');
  // Who the pot goes to once the league is finished: anyone still in, else everyone who went out in the last round.
  let winners = [];
  if (lg.status === 'finished') {
    winners = players.filter((p) => p.alive);
    if (!winners.length) {
      const last = Math.max(...players.map((p) => p.outGw || 0));
      winners = players.filter((p) => p.outGw === last);
    }
  }
  const collected = sum(charges.filter((c) => c.confirmed_at));
  return {
    details, ready, players, charges,
    pot: sum(charges), collected, outstanding: sum(charges.filter(owing)),
    fines: sum(charges.filter((c) => c.kind === 'fine')), fineCount: charges.filter((c) => c.kind === 'fine').length,
    entries: sum(charges.filter((c) => c.kind === 'entry')), entryCount: charges.filter((c) => c.kind === 'entry').length,
    paidCount: players.filter((p) => !p.owed).length,
    me, myOwed: me?.owed || 0, myClaimed: !!me?.claimed,
    entryLocked: !!(ready && myEntry && !myEntry.confirmed_at),
    // A short reference so the admin can match the transfer: league code + first name.
    reference: `${lg.code} ${(nameOf(uid).split(' ')[0] || '').toUpperCase()}`.slice(0, 18),
    winners: winners.map((w) => ({ uid: w.uid, name: w.name, isMe: w.isMe })),
    payouts: payouts.map((x) => ({ ...x, name: nameOf(x.user_id), isMe: x.user_id === uid })),
    myPayout: payouts.find((x) => x.user_id === uid) || null,
  };
}

const rpc = async (fn, args) => must(await sb.rpc(fn, args));
export const setPayDetails = (league, d) => rpc('lms_set_pay_details', { p_league: league, p_name: d.name, p_sort_code: d.sortCode, p_account: d.account, p_link: d.link });
export const claimPaid = (league) => rpc('lms_claim_paid', { p_league: league });
export const confirmPaid = (league, user) => rpc('lms_confirm_paid', { p_league: league, p_user: user });
export const rejectClaim = (league, user) => rpc('lms_reject_claim', { p_league: league, p_user: user });
export const addFine = (league, user, pence, reason) => rpc('lms_add_fine', { p_league: league, p_user: user, p_amount: pence, p_reason: reason });
export const removeFine = (charge) => rpc('lms_remove_fine', { p_charge: charge });
export const payoutSent = (league, user, pence) => rpc('lms_payout_sent', { p_league: league, p_user: user, p_amount: pence });
export const payoutAnswer = (league, got) => rpc('lms_payout_answer', { p_league: league, p_got: got });
