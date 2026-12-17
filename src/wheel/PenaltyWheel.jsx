// The penalty wheel for real leagues. Hand-written, not generated, in the design's style.
//
//   Admin:  sends a spin code to anyone who missed a pick after the deadline, and can send any player still in
//           (themselves included) a spin code at any time, with a reason. That one applies to the open gameweek.
//   Player: enters the spin code from their admin and spins. The server picks the outcome and saves it.
//   Everyone in the league: the penalty wheel board, with every result.
// A missed pick nobody spins for before the gameweek's results are in still costs a life.
import React, { useEffect, useState } from 'react';
import { message, wheelPending, wheelSendCode, wheelSendPenalty, wheelSpinCode } from '../backend/data.js';

const ORANGE = '#ff5b1f';
const OUTCOMES = ['Lose a life', 'Random pick', 'Bottom club pick', '£5 fine', 'No action'];
const RULES = [
  'Lose a life: taken straight away.',
  'Random pick: a random team from this gameweek you haven’t used.',
  'Bottom club pick: the lowest team in the Premier League table you haven’t used.',
  '£5 fine: you keep your place this week and £5 goes on the pot.',
  'No action: you keep your place this week.',
];
const card = { borderRadius: 24, background: '#1a1a1a', border: '1px solid rgba(255,255,255,.05)', padding: 18, display: 'flex', flexDirection: 'column', gap: 12 };
const kicker = { font: "500 12px 'Geist Mono',monospace", color: '#8d8d8a', textTransform: 'uppercase', letterSpacing: '0.06em' };
const body = { font: '400 14px/1.5 Geist,sans-serif', color: '#c9c9c6' };
const small = (on = true) => ({
  height: 40, padding: '0 16px', borderRadius: 20, border: on ? 0 : '1px solid #2a2a2a', cursor: 'pointer',
  background: on ? ORANGE : 'transparent', color: on ? '#fff' : '#f5f5f4', font: '600 14px Geist,sans-serif', flex: 'none',
});
const ago = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

function Wheel({ rot }) {
  return (
    <div style={{ position: 'relative', width: 280, height: 280, margin: '6px auto' }}>
      <div style={{ position: 'absolute', top: -8, left: '50%', transform: 'translateX(-50%)', width: 0, height: 0, borderLeft: '12px solid transparent', borderRight: '12px solid transparent', borderTop: '22px solid #f5f5f4', zIndex: 2 }} />
      <div style={{
        position: 'absolute', inset: 0, borderRadius: '50%',
        background: 'conic-gradient(#ff5b1f 0deg 72deg,#262626 72deg 144deg,#b8400f 144deg 216deg,#1c1c1c 216deg 288deg,#3a3a3a 288deg 360deg)',
        border: '8px solid #1a1a1a', boxShadow: '0 0 0 1px rgba(255,255,255,.06),0 20px 50px rgba(0,0,0,.5),0 0 60px rgba(255,91,31,.15)',
        transform: `rotate(${rot}deg)`, transition: 'transform 4.2s cubic-bezier(.15,.75,.12,1)',
      }}>
        {OUTCOMES.map((o, i) => (
          <span key={o} style={{
            position: 'absolute', left: '50%', top: '50%', width: 90, marginLeft: -45, textAlign: 'center',
            font: '600 12px Geist,sans-serif', color: '#fff',
            transform: `rotate(${i * 72 + 36}deg) translateY(-82px)`,
          }}>{o}</span>
        ))}
      </div>
      <div style={{ position: 'absolute', left: '50%', top: '50%', width: 64, height: 64, margin: -32, borderRadius: 32, background: '#111', border: '1px solid #2a2a2a', display: 'flex', alignItems: 'center', justifyContent: 'center', font: '700 14px Geist,sans-serif' }}>LMS</div>
    </div>
  );
}

export default function PenaltyWheel({ league: L, gw, openGw, onBack, onChanged, flash, initialCode = '' }) {
  const [pending, setPending] = useState({ missed: {}, admin: {} });
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(null);
  const [code, setCode] = useState(initialCode);
  const [rot, setRot] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState(null);
  const cases = L.cases || [];
  const mine = L.myCase;

  useEffect(() => {
    if (L.admin) wheelPending(L.id).then(setPending, () => {});
  }, [L.id, L.admin, cases.length, (L.board || []).length]);
  const codes = pending.missed;

  const shareCode = (c, k) => {
    const link = `${location.origin}${location.pathname}?spin=${k}`;
    const text = `${c.name}, you missed your GW${c.gw} pick in ${L.name}. Your penalty wheel spin code is ${k}. Spin it here: ${link}`;
    if (navigator.share) navigator.share({ text }).catch(() => {});
    else { navigator.clipboard?.writeText(text).catch(() => {}); flash(`Spin code for ${c.name} copied`); }
  };

  const send = async (c) => {
    setBusy(c.uid);
    try {
      const k = await wheelSendCode(L.id, c.uid);
      setPending((x) => ({ ...x, missed: { ...x.missed, [c.uid]: k } }));
      shareCode(c, k);
      onChanged();
    } catch (e) {
      flash(message(e));
    } finally {
      setBusy(null);
    }
  };

  const sharePenalty = (p, k, why) => {
    const link = `${location.origin}${location.pathname}?spin=${k}`;
    const text = `${p.name}, you've got a penalty wheel spin in ${L.name}${why ? ` (${why})` : ''}. Your spin code is ${k}. Spin it here: ${link}`;
    if (navigator.share) navigator.share({ text }).catch(() => {});
    else { navigator.clipboard?.writeText(text).catch(() => {}); flash(`Spin code for ${p.name} copied`); }
  };

  const sendPenalty = async (p) => {
    setBusy('p' + p.uid);
    try {
      const why = reason.trim();
      const k = await wheelSendPenalty(L.id, p.uid, why);
      setPending((x) => ({ ...x, admin: { ...x.admin, [p.uid]: { code: k, reason: why || x.admin[p.uid]?.reason || '' } } }));
      setReason('');
      if (!p.isMe) sharePenalty(p, k, why);
      else { setCode(k); flash('Spin code made. Scroll up to spin it.'); }
      onChanged();
    } catch (e) {
      flash(message(e));
    } finally {
      setBusy(null);
    }
  };

  const spin = async () => {
    if (spinning || code.length !== 6) return;
    setSpinning(true);
    try {
      const r = await wheelSpinCode(code);
      const center = r.outcome * 72 + 36 + (Math.random() * 40 - 20);
      const target = (360 - center + 360) % 360;
      setRot((x) => x + 1800 + ((target - (x % 360)) + 360) % 360);
      setTimeout(() => {
        setSpinning(false);
        setResult(r);
        onChanged();
      }, 4300);
    } catch (e) {
      setSpinning(false);
      flash(message(e));
    }
  };

  const canSpin = code.length === 6 && !spinning;
  return (
    <div data-scroll="main" style={{ position: 'absolute', inset: 0, overflowY: 'auto', padding: '62px 22px 40px', display: 'flex', flexDirection: 'column', gap: 18, background: '#111' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <button onClick={onBack} aria-label="Back" style={{ width: 44, height: 44, borderRadius: 22, border: '1px solid #2a2a2a', background: 'transparent', color: '#f5f5f4', font: '400 22px Geist,sans-serif', cursor: 'pointer' }}>‹</button>
        <span style={{ font: '500 15px Geist,sans-serif', color: ORANGE }}>{L.name} · Penalty wheel</span>
      </div>
      <div style={{ font: '700 40px/1.02 Geist,sans-serif', letterSpacing: '-0.03em' }}>Spin The<br />Wheel</div>
      <div style={body}>Miss a pick, or get a penalty from your admin, and they send you a spin code. Spin it yourself. The result is final and goes on the league's board.</div>

      {/* The player's own spin */}
      {(mine || result) && (
        <div style={{ ...card, border: `1px solid ${result ? 'rgba(255,255,255,.05)' : 'rgba(255,91,31,.45)'}` }}>
          <span style={kicker}>Your spin</span>
          {!result && mine && !mine.notified && <div style={body}>You missed your GW{mine.gw} pick. {L.adminName || 'Your admin'} will send you a spin code.</div>}
          {!result && mine && mine.notified && (
            <>
              <div style={body}>{mine.kind === 'admin'
                ? `${L.adminName || 'Your admin'} has sent you a penalty spin${mine.reason && mine.reason !== 'Penalty from the admin' ? `: ${mine.reason}` : ''}. It counts for GW${openGw ?? mine.gw}. Enter your spin code, then spin.`
                : `You missed your GW${mine.gw} pick. Enter the spin code ${L.adminName || 'your admin'} sent you, then spin.`}</div>
              <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} placeholder="······" disabled={spinning}
                style={{ height: 64, borderRadius: 18, border: `1.5px solid ${code.length === 6 ? ORANGE : '#262626'}`, background: '#111', color: '#f5f5f4', padding: '0 18px', font: "600 26px 'Geist Mono',monospace", letterSpacing: '0.3em', textAlign: 'center' }} />
            </>
          )}
          <Wheel rot={rot} />
          {result ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ ...kicker, color: ORANGE }}>The wheel has spoken</span>
              <span style={{ font: '700 26px Geist,sans-serif' }}>{result.label}</span>
              <span style={body}>{result.detail}</span>
            </div>
          ) : mine?.notified && (
            <button onClick={spin} disabled={!canSpin} style={{ height: 60, borderRadius: 20, border: 0, cursor: 'pointer', font: '600 17px Geist,sans-serif', background: canSpin || spinning ? ORANGE : '#222', color: canSpin || spinning ? '#fff' : '#55554f' }}>
              {spinning ? 'Spinning…' : 'Spin'}
            </button>
          )}
        </div>
      )}

      {/* Admin: send any player a spin code, any time */}
      {L.admin && (
        <div style={{ ...card, border: '1px solid rgba(255,91,31,.45)' }}>
          <span style={kicker}>Send a spin code</span>
          <div style={body}>Send any player still in a penalty spin, for any reason. It counts for {openGw ? `GW${openGw}` : 'the next gameweek'}. Random or bottom club replaces their pick and locks it.</div>
          <input value={reason} onChange={(e) => setReason(e.target.value.slice(0, 80))} placeholder="Reason (optional), e.g. Late payment"
            style={{ height: 50, borderRadius: 16, border: '1.5px solid #262626', background: '#111', color: '#f5f5f4', padding: '0 16px', font: '500 15px Geist,sans-serif' }} />
          {!(L.alive || []).length && <div style={body}>No one is still in.</div>}
          {(L.alive || []).map((p) => {
            const pc = pending.admin[p.uid];
            const b = busy === 'p' + p.uid;
            return (
              <div key={p.uid} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: '1px solid #262626' }}>
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ font: '600 15px Geist,sans-serif' }}>{p.name}{p.isMe ? ' (you)' : ''}</span>
                  {pc && <span style={{ font: '400 12.5px Geist,sans-serif', color: '#8d8d8a' }}>Code <span style={{ font: "600 13px 'Geist Mono',monospace", color: '#f5f5f4', letterSpacing: '0.1em' }}>{pc.code}</span> · waiting to spin</span>}
                </div>
                {pc
                  ? <button style={small(false)} disabled={b} onClick={() => (reason.trim() ? sendPenalty(p) : sharePenalty(p, pc.code, pc.reason === 'Penalty from the admin' ? '' : pc.reason))}>Send again</button>
                  : <button style={small()} disabled={b} onClick={() => sendPenalty(p)}>{b ? 'Sending…' : 'Send code'}</button>}
              </div>
            );
          })}
        </div>
      )}

      {/* Admin: who needs a spin code */}
      {L.admin && (
        <div style={card}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={kicker}>Missed picks{gw ? ` · GW${gw}` : ''}</span>
            <span style={{ ...kicker, color: cases.length ? ORANGE : '#8d8d8a' }}>{cases.length || 'None'}</span>
          </div>
          {!cases.length && <div style={body}>No one needs a spin. After each deadline, anyone still in who didn't pick shows up here.</div>}
          {cases.map((c) => {
            const k = codes[c.uid];
            return (
              <div key={c.uid} style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 0', borderTop: '1px solid #262626' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <span style={{ font: '600 16px Geist,sans-serif' }}>{c.name}</span>
                  <span style={{ font: '400 13px Geist,sans-serif', color: '#8d8d8a' }}>{c.reason}</span>
                </div>
                {k ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ flex: 1, font: "600 20px 'Geist Mono',monospace", letterSpacing: '0.2em' }}>{k}</span>
                    <button style={small(false)} onClick={() => shareCode(c, k)}>Send again</button>
                  </div>
                ) : (
                  <button style={small()} disabled={busy === c.uid} onClick={() => send(c)}>{busy === c.uid ? 'Sending…' : 'Send spin code'}</button>
                )}
                {k && <span style={{ font: '400 13px Geist,sans-serif', color: '#8d8d8a' }}>Waiting for {c.name.split(' ')[0]} to spin.</span>}
              </div>
            );
          })}
          {!!cases.length && <div style={{ font: '400 12px/1.5 Geist,sans-serif', color: '#77776f' }}>If someone doesn't spin before the GW{gw} results are in, their missed pick costs a life.</div>}
        </div>
      )}

      {/* Everyone: the league's board */}
      <div style={card}>
        <span style={kicker}>Penalty wheel board</span>
        {!(L.board || []).length && <div style={body}>No spins yet.</div>}
        {(L.board || []).map((b, i) => (
          <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '10px 0', borderTop: i ? '1px solid #262626' : 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
              <span style={{ font: '600 15px Geist,sans-serif', color: b.mine ? '#ff7a47' : '#f5f5f4' }}>{b.name}{b.mine ? ' (you)' : ''}</span>
              <span style={{ font: '600 13px Geist,sans-serif', color: b.outcome === 0 ? '#e5734d' : b.outcome >= 3 ? '#c9c9c6' : ORANGE }}>{b.label}</span>
            </div>
            <span style={{ font: '400 13px/1.45 Geist,sans-serif', color: '#9a9a97' }}>GW{b.gw} · {b.reason ? `${b.reason}. ` : ''}{b.detail} · {ago(b.at)}</span>
          </div>
        ))}
      </div>

      <div style={card}>
        <span style={kicker}>What the wheel can do</span>
        {RULES.map((r) => <div key={r} style={{ ...body, fontSize: 13 }}>{r}</div>)}
      </div>
    </div>
  );
}
