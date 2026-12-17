// A player's pick history in one league: every gameweek they've played, the team they picked, the score, and
// whether it won or cost them a life. Hand-written, not generated, in the design's style (see the wheel screen).
// Opened by tapping a player on the league table.
//
// What a player can see comes from the database's rules: their own picks any time, everyone else's once that
// gameweek's deadline has passed.
import React, { useEffect, useState } from 'react';
import { sb } from '../backend/data.js';

const ORANGE = '#ff5b1f';
const card = { borderRadius: 24, background: '#1a1a1a', border: '1px solid rgba(255,255,255,.05)', padding: '4px 0' };
const kicker = { font: "500 12px 'Geist Mono',monospace", color: '#8d8d8a', textTransform: 'uppercase', letterSpacing: '0.06em' };
const ini = (n) => n.replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).map((x) => x[0]).join('').slice(0, 2).toUpperCase() || '?';
const icons = (lives, lost) => '⚽'.repeat(Math.max(0, lives - lost)) + '☠️'.repeat(Math.min(lost, lives));

/** The fixtures behind a set of picks: { id: { home, away, home_goals, away_goals } }. */
async function loadFixtures(ids) {
  if (!sb || !ids.length) return {};
  const { data } = await sb.from('fixtures').select('id, home, away, home_goals, away_goals').in('id', ids);
  return Object.fromEntries((data || []).map((f) => [f.id, f]));
}

// How each result reads. `life` marks the ones that cost a life.
const CHIP = {
  W: { text: 'Won', bg: ORANGE, fg: '#fff' },
  D: { text: 'Drew', life: true },
  L: { text: 'Lost', life: true },
  X: { text: 'No pick', life: true },
  P: { text: 'Survived', bg: '#262626', fg: '#c9c9c6' },
};

/**
 * One row per gameweek, oldest first, with whether that loss was the one that knocked them out.
 */
export function historyRows(picks, lives, fx = {}) {
  let lost = 0;
  return [...picks].sort((a, b) => a.gw - b.gw).map((p) => {
    const f = p.fixture_id ? fx[p.fixture_id] : null;
    const chip = p.result ? CHIP[p.result] : null;
    if (chip?.life) lost++;
    const home = f && p.team === f.home;
    const opp = f ? (home ? `v ${f.away} (H)` : `v ${f.home} (A)`) : '';
    const score = f && f.home_goals != null && f.away_goals != null ? `${f.home_goals}–${f.away_goals}` : '';
    let team = p.team;
    let sub = [opp, score].filter(Boolean).join(' · ');
    if (!p.team) {
      team = p.source === 'wheel' ? 'Penalty wheel' : 'No pick made';
      sub = p.source === 'wheel' ? (p.result === 'X' ? 'The wheel took a life' : 'The wheel let them off') : 'Missed the deadline';
    } else if (p.source === 'wheel') sub = ['Given by the penalty wheel', score].filter(Boolean).join(' · ');
    return { gw: p.gw, team, sub, result: p.result || null, chip, life: !!chip?.life, out: !!chip?.life && lost === lives, livesLeft: lives - lost };
  });
}

export default function PickHistory({ league: L, player, openGw, passed, onBack }) {
  const lives = L.lives || 1;
  const picks = (L.picks || []).filter((p) => p.user_id === player.uid);
  const [fx, setFx] = useState({});
  const ids = picks.map((p) => p.fixture_id).filter(Boolean);
  useEffect(() => {
    let live = true;
    loadFixtures(ids).then((x) => live && setFx(x), () => {});
    return () => { live = false; };
  }, [ids.join(',')]);

  const rows = historyRows(picks, lives, fx).reverse(); // newest first
  const wins = rows.filter((r) => r.result === 'W').length;
  const used = [...new Set([...picks].sort((a, b) => a.gw - b.gw).map((p) => p.team).filter(Boolean))];
  const out = player.lost >= lives;
  // This gameweek, before the deadline: others' picks are hidden, so say so rather than show nothing.
  const hiddenNow = !player.isMe && openGw && !passed && !out && L.started && !rows.some((r) => r.gw === openGw);
  const stats = [
    { value: String(wins), label: wins === 1 ? 'Win' : 'Wins', color: ORANGE },
    { value: String(Math.min(player.lost, lives)), label: lives > 1 ? `Lives lost of ${lives}` : 'Lives lost', color: '#f5f5f4' },
    { value: String(used.length), label: 'Teams used', color: '#f5f5f4' },
  ];

  return (
    <div data-scroll="main" style={{ position: 'absolute', inset: 0, overflowY: 'auto', padding: '62px 22px 40px', display: 'flex', flexDirection: 'column', gap: 20, background: '#111', animation: 'rise .3s' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <button onClick={onBack} aria-label="Back" style={{ width: 48, height: 48, borderRadius: 24, border: 0, background: '#1c1c1c', color: '#f5f5f4', font: '400 26px Geist,sans-serif', cursor: 'pointer', paddingBottom: 4 }}>‹</button>
        <span style={{ font: '500 15px Geist,sans-serif', color: ORANGE }}>{L.name} · Pick history</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <div style={{ width: 56, height: 56, borderRadius: 28, background: player.isMe ? ORANGE : '#262626', color: player.isMe ? '#fff' : '#c9c9c6', display: 'flex', alignItems: 'center', justifyContent: 'center', font: '600 17px Geist,sans-serif', flex: 'none' }}>{ini(player.name)}</div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ font: '700 28px/1.1 Geist,sans-serif', letterSpacing: '-0.02em' }}>{player.name}</span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span style={{ font: '15px/1 system-ui', letterSpacing: 2, whiteSpace: 'nowrap' }}>{icons(lives, player.lost)}</span>
            <span style={{ font: '500 13px Geist,sans-serif', color: out ? '#8d8d8a' : '#ff7a47', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{out ? 'Knocked out' : lives > 1 && lives - player.lost === 1 ? 'Still in · last life' : 'Still in'}</span>
          </span>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 10 }}>
        {stats.map((s) => (
          <div key={s.label} style={{ borderRadius: 20, background: '#1a1a1a', border: '1px solid rgba(255,255,255,.05)', padding: '16px 8px 14px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
            <span style={{ font: '600 24px/1 Geist,sans-serif', letterSpacing: '-0.02em', color: s.color }}>{s.value}</span>
            <span style={{ font: '400 12.5px Geist,sans-serif', color: '#9a9a97', textAlign: 'center' }}>{s.label}</span>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <span style={{ font: '600 19px Geist,sans-serif' }}>Every Pick</span>
          <span style={{ font: '400 12px Geist,sans-serif', color: '#8d8d8a', whiteSpace: 'nowrap' }}>Newest first</span>
        </div>
        <div style={card}>
          {hiddenNow && (
            <Row gw={openGw} team="Hidden until the deadline" sub={`Everyone’s picks show once GW${openGw} picks close`} dim
              chip={<span style={{ ...chipBase, border: '1px dashed #3a3a3a', color: '#8d8d8a' }}>Locked</span>} first />
          )}
          {!rows.length && !hiddenNow && (
            <div style={{ padding: '22px 18px', font: '400 14px/1.5 Geist,sans-serif', color: '#8d8d8a', textAlign: 'center' }}>
              {L.started ? 'No picks to show yet. Picks appear here once each deadline passes.' : `Picks start in ${L.start}.`}
            </div>
          )}
          {rows.map((r, i) => (
            <Row key={r.gw} gw={r.gw} team={r.team} sub={r.sub} first={i === 0 && !hiddenNow} life={r.life}
              chip={<ResultChip r={r} isOpen={r.gw === openGw && !passed} />} />
          ))}
        </div>
        <span style={{ font: '400 12px/1.5 Geist,sans-serif', color: '#77776f' }}>A draw, a loss or a missed pick costs a life. A postponed match counts as a survive.</span>
      </div>

      {!!used.length && (
        <div style={{ borderRadius: 22, background: '#1a1a1a', border: '1px solid rgba(255,255,255,.05)', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', font: '400 13px Geist,sans-serif', color: '#8d8d8a' }}><span>Teams used</span><span>{used.length} of 20</span></div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {used.map((t) => <span key={t} style={{ height: 30, padding: '0 12px', borderRadius: 15, background: '#242424', font: '500 13px Geist,sans-serif', color: '#8d8d8a', display: 'flex', alignItems: 'center', textDecoration: 'line-through' }}>{t}</span>)}
          </div>
        </div>
      )}
    </div>
  );
}

const chipBase = { height: 28, padding: '0 11px', borderRadius: 14, font: '600 12.5px Geist,sans-serif', display: 'flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap', flex: 'none' };

function ResultChip({ r, isOpen }) {
  if (!r.chip) {
    return <span style={{ ...chipBase, border: '1px solid #2a2a2a', color: '#c9c9c6' }}>{isOpen ? 'Locked in' : 'Waiting'}</span>;
  }
  if (!r.life) return <span style={{ ...chipBase, background: r.chip.bg, color: r.chip.fg }}>{r.chip.text}</span>;
  return (
    <span style={{ ...chipBase, border: '1px solid rgba(229,115,77,.45)', color: '#e5734d' }}>
      <span style={{ font: '13px/1 system-ui' }}>☠️</span>{r.out ? 'Out' : 'Lost a life'}
    </span>
  );
}

function Row({ gw, team, sub, chip, first, life, dim }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderTop: first ? 0 : '1px solid rgba(255,255,255,.05)' }}>
      <div style={{ width: 46, height: 40, borderRadius: 12, background: life ? 'rgba(229,115,77,.1)' : '#222', color: life ? '#e5734d' : '#c9c9c6', display: 'flex', alignItems: 'center', justifyContent: 'center', font: "600 12px 'Geist Mono',monospace", flex: 'none' }}>GW{gw}</div>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ font: '500 15px Geist,sans-serif', color: dim ? '#8d8d8a' : '#f5f5f4', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{team}</span>
        {sub && <span style={{ font: '400 12px Geist,sans-serif', color: '#8d8d8a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sub}</span>}
      </div>
      {chip}
    </div>
  );
}
