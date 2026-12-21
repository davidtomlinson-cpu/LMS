// A player's "what I owe" screen for one league: the breakdown, how to pay the admin (bank details and/or a payment
// link, with a reference), and "I've paid". Then it waits for the admin to confirm. Hand-written, not generated.
import React, { useState } from 'react';
import { claimPaid, gbp, message } from '../backend/data.js';
import { ORANGE, backBtn, btn, card, kv, mono, note, orangeCard, sub, tag, title, ukTime } from './ui.js';

export default function PayScreen({ league: L, onBack, onPick, flash, onChanged }) {
  const m = L.money;
  const me = m.me || { charges: [], owed: 0 };
  const open = me.charges.filter((c) => !c.confirmed_at);
  const done = me.charges.filter((c) => c.confirmed_at);
  const d = m.details;
  const [busy, setBusy] = useState(false);
  const owed = me.owed;

  const copy = (text, what) => navigator.clipboard?.writeText(text).then(() => flash(`${what} copied`), () => {});
  const claim = async () => {
    setBusy(true);
    try {
      await claimPaid(L.id);
      flash(`Thanks. ${L.adminName || 'Your admin'} will confirm it.`);
      await onChanged();
    } catch (e) {
      flash(message(e));
    } finally {
      setBusy(false);
    }
  };
  const Row = ({ k, v, accent, plain }) => (
    <div style={kv}><span>{k}</span><b style={{ color: accent ? ORANGE : '#f5f5f4', fontWeight: 500, fontFamily: plain ? 'Geist,sans-serif' : mono }}>{v}</b></div>
  );

  return (
    <div data-scroll="main" style={{ position: 'absolute', inset: 0, overflowY: 'auto', padding: '56px 22px 40px', display: 'flex', flexDirection: 'column', gap: 18, animation: 'rise .3s' }}>
      <button onClick={onBack} aria-label="Back" style={backBtn}>‹</button>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={{ font: '500 15px Geist,sans-serif', color: ORANGE }}>{L.name} · {owed ? (me.claimed ? 'Payment sent' : 'You owe') : 'All paid'}</span>
        <span style={{ font: '700 52px/1.05 Geist,sans-serif', letterSpacing: '-0.025em' }}>{gbp(owed)}</span>
      </div>

      {owed > 0 && me.claimed && (
        <div style={orangeCard}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <div style={{ width: 40, height: 40, borderRadius: 20, border: `2px solid ${ORANGE}`, color: ORANGE, display: 'flex', alignItems: 'center', justifyContent: 'center', font: '600 18px Geist,sans-serif', flex: 'none' }}>…</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span style={title}>Waiting for {L.adminName || 'your admin'} to confirm</span>
              <span style={sub}>You said you paid {gbp(owed)}{me.claimedAt ? ` (${ukTime(me.claimedAt)})` : ''}.{m.entryLocked ? ' Your picks unlock once it\'s confirmed.' : ''}</span>
            </div>
          </div>
        </div>
      )}

      {open.length > 0 && (
        <div style={card}>
          <span style={tag}>What it's for</span>
          <div>{open.map((c) => <Row key={c.id} k={c.kind === 'entry' ? 'Entry fee' : `Fine · ${c.reason}`} v={gbp(c.amount)} />)}</div>
        </div>
      )}

      {owed > 0 && !me.claimed && (m.ready ? (
        <>
          <div style={card}>
            <span style={tag}>Pay {L.adminName || 'your admin'}</span>
            <div>
              {d.account && <><Row k="Name" v={d.name} plain /><Row k="Sort code" v={d.sortCode} /><Row k="Account" v={d.account} /></>}
              <Row k="Reference" v={m.reference} accent />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: d.account && d.link ? '1fr 1fr' : '1fr', gap: 8 }}>
              {d.account && <button style={{ ...btn(false), height: 42 }} onClick={() => copy(`${d.name}\n${d.sortCode}\n${d.account}\nRef: ${m.reference}`, 'Bank details')}>Copy details</button>}
              {d.link && <a href={d.link} target="_blank" rel="noopener noreferrer" style={{ ...btn(false), height: 42, display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' }}>Open payment link</a>}
            </div>
          </div>
          <button disabled={busy} onClick={claim} style={{ ...btn(true), height: 54, borderRadius: 16, font: '600 15px Geist,sans-serif' }}>{busy ? 'Saving…' : `I've paid ${gbp(owed)}`}</button>
          <span style={{ ...note, textAlign: 'center' }}>{L.adminName || 'Your admin'} checks their bank and ticks you off.{m.entryLocked ? ' Your picks unlock as soon as they do.' : ''}</span>
        </>
      ) : (
        <div style={card}>
          <span style={title}>Waiting for payment details</span>
          <span style={sub}>{L.adminName || 'Your admin'} hasn't added how to pay yet. Ask them in the chat, or pay them however you usually do.</span>
        </div>
      ))}

      {owed === 0 && (
        <div style={card}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <div style={{ width: 40, height: 40, borderRadius: 20, background: ORANGE, display: 'flex', alignItems: 'center', justifyContent: 'center', font: '700 18px Geist,sans-serif', flex: 'none' }}>✓</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span style={title}>You're all paid up</span>
              <span style={sub}>The pot is {gbp(m.pot)}.</span>
            </div>
          </div>
          {onPick && L.status === 'open' && !L.meOut && <button style={btn(true)} onClick={onPick}>Make your pick</button>}
        </div>
      )}

      {done.length > 0 && (
        <div style={card}>
          <span style={tag}>Paid</span>
          <div>{done.map((c) => <Row key={c.id} k={c.kind === 'entry' ? 'Entry fee' : `Fine · ${c.reason}`} v={gbp(c.amount)} />)}</div>
        </div>
      )}
    </div>
  );
}
