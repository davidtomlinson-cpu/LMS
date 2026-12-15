// Live fixtures and results search (National League and above, from footballdata.io via Supabase).
// Hand-written, not generated: open it at #live-fixtures.
import React, { useEffect, useRef, useState } from 'react';
import { configured, getLeagues, getMatches, search } from './leagueData.js';

const ORANGE = '#ff5b1f';
const card = { borderRadius: 22, background: '#1a1a1a', border: '1px solid rgba(255,255,255,.05)' };
const muted = { font: '400 12px Geist,sans-serif', color: '#8d8d8a' };
const uk = (iso, opts) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...opts }).format(new Date(iso));
const dayOf = (iso) => uk(iso, { weekday: 'short', day: 'numeric', month: 'short' });
const timeOf = (iso) => uk(iso, { hour: '2-digit', minute: '2-digit', hour12: false });

function Chip({ on, children, onClick }) {
  return (
    <button onClick={onClick} style={{
      height: 34, padding: '0 14px', borderRadius: 17, border: on ? 'none' : '1px solid #2a2a2a', cursor: 'pointer',
      background: on ? ORANGE : 'transparent', color: on ? '#111' : '#d4d4d1', font: '600 13px Geist,sans-serif', flex: 'none',
    }}>{children}</button>
  );
}

function MatchRow({ m, kind }) {
  const score = (g) => (g == null ? '' : g);
  const won = (a, b) => (a != null && b != null && a > b ? 700 : 500);
  return (
    <div style={{ ...card, padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', ...muted }}>
        <span>{kind === 'fixtures' ? `${timeOf(m.kickoff)}` : 'Full time'}</span>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginLeft: 10 }}>{m.league}</span>
      </div>
      {[[m.home, m.homeGoals, m.awayGoals], [m.away, m.awayGoals, m.homeGoals]].map(([name, g, o], i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ flex: 1, minWidth: 0, font: `${won(g, o)} 15px Geist,sans-serif`, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
          {kind === 'results' && <span style={{ font: `${won(g, o)} 15px 'Geist Mono',monospace` }}>{score(g)}</span>}
        </div>
      ))}
    </div>
  );
}

export default function LiveFixtures() {
  const [leagues, setLeagues] = useState([]);
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [target, setTarget] = useState(null); // { league: id, label } or { team: id, label }
  const [kind, setKind] = useState('results');
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const seq = useRef(0);

  useEffect(() => {
    if (!configured) return;
    getLeagues().then((ls) => {
      setLeagues(ls);
      if (ls[0]) setTarget((t) => t || { league: ls[0].id, label: ls[0].name });
    }).catch((e) => setError(e.message));
  }, []);

  // Search as you type, after a short pause.
  useEffect(() => {
    if (!configured || q.trim().length < 2) return setFound(null);
    const t = setTimeout(() => search(q.trim()).then(setFound).catch((e) => setError(e.message)), 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (!target) return;
    const n = ++seq.current;
    setBusy(true); setError('');
    const { label, ...ids } = target;
    getMatches(kind, ids)
      .then((d) => n === seq.current && setData(d))
      .catch((e) => n === seq.current && (setData(null), setError(e.message)))
      .finally(() => n === seq.current && setBusy(false));
  }, [target, kind]);

  const pick = (t) => { setTarget(t); setQ(''); setFound(null); };
  const groups = [];
  for (const m of data?.matches || []) {
    const d = dayOf(m.kickoff);
    if (groups.at(-1)?.day !== d) groups.push({ day: d, items: [] });
    groups.at(-1).items.push(m);
  }

  return (
    <div className="stage" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 20px' }}>
      <div className="device" style={{ width: 390, height: 844, borderRadius: 56, background: '#050505', padding: 10, boxShadow: '0 40px 90px rgba(0,0,0,.22),0 0 0 1.5px #2a2a2a', flex: 'none' }}>
        <div className="screen" style={{ position: 'relative', width: '100%', height: '100%', borderRadius: 46, overflow: 'auto', background: '#111', color: '#f5f5f4' }}>
          <div style={{ padding: '54px 22px 40px', display: 'flex', flexDirection: 'column', gap: 18, animation: 'rise .3s' }}>
            <a href="#" onClick={(e) => { e.preventDefault(); location.hash = ''; }} style={{ ...muted, color: ORANGE, textDecoration: 'none' }}>‹ Back to the game</a>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span style={{ font: '500 15px Geist,sans-serif', color: ORANGE }}>National League and above</span>
              <span style={{ font: '700 36px/1.08 Geist,sans-serif', letterSpacing: '-0.025em' }}>Fixtures<br />&amp; Results</span>
            </div>

            {!configured ? (
              <div style={{ ...card, padding: 16, ...muted, fontSize: 14, lineHeight: 1.45 }}>
                Live data isn't switched on for this build yet. It needs the Supabase settings
                VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.
              </div>
            ) : (
              <>
                <div style={{ position: 'relative' }}>
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a team or league, e.g. Wrexham"
                    style={{ width: '100%', height: 48, borderRadius: 16, border: '1px solid #2a2a2a', background: '#1a1a1a', color: '#f5f5f4', padding: '0 16px', font: '400 15px Geist,sans-serif' }} />
                  {found && (
                    <div style={{ ...card, position: 'absolute', zIndex: 2, top: 54, left: 0, right: 0, maxHeight: 300, overflow: 'auto', background: '#1f1f1f', padding: 6 }}>
                      {[...found.leagues.map((l) => ({ league: l.id, label: l.name, sub: 'League' })),
                        ...found.teams.map((t) => ({ team: t.id, label: t.name, sub: t.league }))].map((r) => (
                        <button key={`${r.sub}${r.league ?? r.team}`} onClick={() => pick({ league: r.league, team: r.team, label: r.label })}
                          style={{ display: 'flex', width: '100%', justifyContent: 'space-between', gap: 10, padding: '10px 10px', border: 'none', background: 'transparent', color: '#f5f5f4', cursor: 'pointer', textAlign: 'left', borderRadius: 12 }}>
                          <span style={{ font: '600 14px Geist,sans-serif' }}>{r.label}</span>
                          <span style={{ ...muted, whiteSpace: 'nowrap' }}>{r.sub}</span>
                        </button>
                      ))}
                      {!found.leagues.length && !found.teams.length && <div style={{ ...muted, padding: 10 }}>No team or league matches "{q}".</div>}
                    </div>
                  )}
                </div>

                {leagues.length > 0 && (
                  <div style={{ display: 'flex', gap: 8, overflowX: 'auto', margin: '0 -22px', padding: '0 22px' }}>
                    {leagues.map((l) => <Chip key={l.id} on={target?.league === l.id} onClick={() => pick({ league: l.id, label: l.name })}>{l.name}</Chip>)}
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Chip on={kind === 'results'} onClick={() => setKind('results')}>Results</Chip>
                  <Chip on={kind === 'fixtures'} onClick={() => setKind('fixtures')}>Fixtures</Chip>
                  {target && <span style={{ ...muted, marginLeft: 'auto', textAlign: 'right' }}>{target.label}</span>}
                </div>

                {error && <div style={{ ...card, padding: 14, color: '#ff8a65', font: '500 14px Geist,sans-serif' }}>{error}</div>}
                {busy && !data && <div style={muted}>Loading…</div>}
                {data && !groups.length && !busy && <div style={muted}>No {kind} in this period.</div>}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 22, opacity: busy ? 0.5 : 1 }}>
                  {groups.map((g) => (
                    <div key={g.day} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <span style={{ font: '600 17px Geist,sans-serif' }}>{g.day}</span>
                      {g.items.map((m) => <MatchRow key={m.id} m={m} kind={kind} />)}
                    </div>
                  ))}
                </div>
                {data && <span style={{ ...muted, fontSize: 11 }}>Data from footballdata.io · updated {timeOf(data.updated)}</span>}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
