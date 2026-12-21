// The admin's Payments screen for one league, opened from League admin: the pot, who's paid, who says they've paid
// (confirm or "not arrived"), fines, the bank details players see, and paying the winner when the league ends.
// Hand-written, not generated. The rules live on the server (supabase/migrations/20261221220000_league_money.sql).
import React, { useState } from 'react';
import { addFine, confirmPaid, gbp, message, payoutSent, rejectClaim, removeFine, setPayDetails } from '../backend/data.js';
import { ORANGE, backBtn, btn, card, hotCard, ini, input, kv, mono, note, orangeCard, pill, sub, tag, title, ukTime } from './ui.js';

const FINES = [200, 500, 1000];

export default function LeagueMoney({ league: L, onBack, flash, onChanged }) {
  const m = L.money;
  const [open, setOpen] = useState(null); // expanded player
  const [sheet, setSheet] = useState(null); // 'fine' | 'details'
  const [busy, setBusy] = useState(false);
  const act = async (fn, ok) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      if (ok) flash(ok);
      await onChanged();
      return true;
    } catch (e) {
      flash(message(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const first = (n) => n.split(' ')[0];
  const players = [...m.players].sort((a, b) => (b.claimed - a.claimed) || (b.owed - a.owed) || a.name.localeCompare(b.name));
  const finished = L.status === 'finished';

  return (
    <div data-scroll="main" style={{ position: 'absolute', inset: 0, overflowY: 'auto', padding: '56px 22px 40px', display: 'flex', flexDirection: 'column', gap: 16, animation: 'rise .3s' }}>
      <button onClick={onBack} aria-label="Back" style={backBtn}>‹</button>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={{ font: '500 15px Geist,sans-serif', color: ORANGE }}>League admin · Payments</span>
        <span style={{ font: '700 34px/1.08 Geist,sans-serif', letterSpacing: '-0.025em' }}>{L.name}</span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8 }}>
        {[[gbp(m.pot), 'Pot', true], [`${m.paidCount}/${m.players.length}`, 'All paid'], [gbp(m.outstanding), 'Owed']].map(([a, b, o]) => (
          <div key={b} style={{ borderRadius: 18, background: '#161616', border: '1px solid #222', padding: '12px 6px', textAlign: 'center' }}>
            <div style={{ font: '600 22px Geist,sans-serif', color: o ? ORANGE : '#f5f5f4' }}>{a}</div>
            <div style={{ font: '400 12px Geist,sans-serif', color: '#8d8d8a' }}>{b}</div>
          </div>
        ))}
      </div>

      {!m.ready && (
        <div style={hotCard}>
          <span style={title}>Add how players pay you</span>
          <span style={sub}>Your bank details or a payment link, shown to everyone in this league. Once they're in, anyone whose entry you haven't confirmed can't pick.</span>
          <button style={btn(true)} onClick={() => setSheet('details')}>Add bank details</button>
        </div>
      )}

      {finished && <Payout L={L} m={m} act={act} busy={busy} />}

      <div style={{ ...orangeCard, gap: 4 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginBottom: 6 }}>
          <span style={title}>Payments</span>
          <span style={sub}>Tick players off when the money lands. Tap a player for more.</span>
        </div>
        {players.map((p) => {
          const owes = p.charges.filter((c) => !c.confirmed_at);
          const subline = !p.charges.length ? 'Nothing to pay'
            : p.claimed ? `Says paid ${gbp(p.owed)}${p.claimedAt ? ` · ${ukTime(p.claimedAt)}` : ''}`
              : p.owed ? owes.map((c) => (c.kind === 'entry' ? `Entry ${gbp(c.amount)}` : `${gbp(c.amount)} fine`)).join(' + ')
                : `Paid ${gbp(p.paid)}`;
          const isOpen = open === p.uid;
          return (
            <div key={p.uid} style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '8px 0', borderTop: '1px solid #222' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }} onClick={() => setOpen(isOpen ? null : p.uid)}>
                <span style={{ width: 34, height: 34, borderRadius: 17, background: p.isMe ? ORANGE : '#262626', color: p.isMe ? '#fff' : '#c9c9c6', font: '600 12px Geist,sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>{ini(p.name)}</span>
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                  <span style={{ font: '500 14px Geist,sans-serif' }}>{p.name}{p.isMe ? ' (you)' : ''}</span>
                  <span style={{ ...sub, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{subline}</span>
                </div>
                {p.claimed ? <button style={pill('confirm')} onClick={(e) => { e.stopPropagation(); act(() => confirmPaid(L.id, p.uid), `${first(p.name)} ticked off as paid`); }}>Confirm</button>
                  : p.owed ? <span style={pill('owes')}>Owes {gbp(p.owed)}</span>
                    : p.charges.length ? <span style={pill('paid')}>Paid ✓</span> : null}
              </div>
              {isOpen && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '4px 0 6px 44px' }}>
                  {p.charges.map((c) => (
                    <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8, font: '400 13px Geist,sans-serif', color: '#c9c9c6' }}>
                      <span style={{ flex: 1 }}>{c.kind === 'entry' ? 'Entry fee' : `Fine · ${c.reason}`}</span>
                      <span style={{ fontFamily: mono }}>{gbp(c.amount)}</span>
                      <span style={{ color: c.confirmed_at ? '#8d8d8a' : '#e5734d', width: 52, textAlign: 'right' }}>{c.confirmed_at ? 'Paid' : 'Owed'}</span>
                      {c.kind === 'fine' && !c.confirmed_at && (
                        <button onClick={() => act(() => removeFine(c.id), 'Fine removed')} style={{ border: 0, background: 'transparent', color: '#8d8d8a', cursor: 'pointer', font: '400 13px Geist,sans-serif', textDecoration: 'underline' }}>Remove</button>
                      )}
                    </div>
                  ))}
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {p.owed > 0 && !p.claimed && <button style={{ ...btn(false), height: 38 }} onClick={() => act(() => confirmPaid(L.id, p.uid), `${first(p.name)} ticked off as paid`)}>Mark {gbp(p.owed)} paid</button>}
                    {p.claimed && <button style={{ ...btn(false), height: 38 }} onClick={() => act(() => rejectClaim(L.id, p.uid), `${first(p.name)} will be asked to pay again`)}>Not arrived</button>}
                    {!finished && <button style={{ ...btn(false), height: 38 }} onClick={() => setSheet({ fine: p.uid })}>Fine {first(p.name)}</button>}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: finished ? '1fr' : '1fr 1fr', gap: 8 }}>
        {!finished && <button style={btn(false)} onClick={() => setSheet({ fine: null })}>Add a fine</button>}
        <button style={btn(false)} onClick={() => setSheet('details')}>{m.ready ? 'Bank details' : 'Add bank details'}</button>
      </div>
      {m.ready && (
        <div style={{ ...card, gap: 4 }}>
          <span style={tag}>Players see</span>
          {m.details.account && <span style={{ font: `500 14px ${mono}` }}>{m.details.name} · {m.details.sortCode} · {m.details.account}</span>}
          {m.details.link && <span style={{ ...sub, wordBreak: 'break-all' }}>{m.details.link}</span>}
        </div>
      )}

      {sheet && (
        <>
          <div onClick={() => setSheet(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', zIndex: 30 }} />
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 31, background: '#1a1a1a', borderRadius: '28px 28px 0 0', borderTop: '1px solid #2a2a2a', padding: '14px 22px 30px', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <span style={{ width: 40, height: 5, borderRadius: 3, background: '#3a3a3a', alignSelf: 'center' }} />
            {sheet === 'details'
              ? <DetailsForm m={m} busy={busy} onSave={async (d) => (await act(() => setPayDetails(L.id, d), 'Payment details saved')) && setSheet(null)} />
              : <FineForm L={L} m={m} who={sheet.fine} busy={busy} onSave={async (uid, pence, why) => (await act(() => addFine(L.id, uid, pence, why), 'Fine added')) && setSheet(null)} />}
          </div>
        </>
      )}
    </div>
  );
}

function FineForm({ m, who: initialWho, busy, onSave }) {
  const [who, setWho] = useState(initialWho);
  const [amt, setAmt] = useState(500);
  const [other, setOther] = useState('');
  const [why, setWhy] = useState('');
  const chip = (on) => ({ height: 34, padding: '0 14px', borderRadius: 17, border: `1px solid ${on ? '#f5f5f4' : '#2a2a2a'}`, background: on ? '#f5f5f4' : 'transparent', color: on ? '#111' : '#c9c9c6', font: '500 13px Geist,sans-serif', cursor: 'pointer' });
  const pence = amt === 'other' ? Math.round(parseFloat(other || '0') * 100) : amt;
  const ok = who && pence > 0 && pence <= 10000 && !busy;
  const name = m.players.find((p) => p.uid === who)?.name.split(' ')[0];
  return (
    <>
      <span style={{ font: '600 20px Geist,sans-serif' }}>Add a fine</span>
      <span style={tag}>Who</span>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', maxHeight: 120, overflowY: 'auto' }}>
        {m.players.map((p) => <button key={p.uid} style={chip(who === p.uid)} onClick={() => setWho(p.uid)}>{p.name}</button>)}
      </div>
      <span style={tag}>How much</span>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {FINES.map((f) => <button key={f} style={chip(amt === f)} onClick={() => setAmt(f)}>{gbp(f)}</button>)}
        <button style={chip(amt === 'other')} onClick={() => setAmt('other')}>Other</button>
        {amt === 'other' && <input autoFocus inputMode="decimal" placeholder="£" value={other} onChange={(e) => setOther(e.target.value.replace(/[^0-9.]/g, '').slice(0, 6))} style={{ ...input, width: 90, height: 36 }} />}
      </div>
      <span style={tag}>Why</span>
      <input value={why} maxLength={80} onChange={(e) => setWhy(e.target.value)} placeholder="e.g. Late pick GW18" style={input} />
      <span style={note}>Fines go into the pot and show on {name || 'their'}{name ? "'s" : ''} Home screen. They don't lock picks.</span>
      <button disabled={!ok} onClick={() => onSave(who, pence, why)} style={{ ...btn(true, !ok), height: 52 }}>{busy ? 'Saving…' : `Add ${pence > 0 ? gbp(pence) + ' ' : ''}fine`}</button>
    </>
  );
}

function DetailsForm({ m, busy, onSave }) {
  const [d, setD] = useState({ ...m.details });
  const set = (k) => (e) => setD({ ...d, [k]: e.target.value });
  const label = { ...tag, marginBottom: -6 };
  return (
    <>
      <span style={{ font: '600 20px Geist,sans-serif' }}>How players pay you</span>
      <span style={sub}>Everyone in this league sees these. Add bank details, a payment link (Monzo, PayPal), or both.</span>
      <span style={label}>Name on the account</span>
      <input value={d.name} onChange={set('name')} maxLength={60} placeholder="e.g. D Smith" style={input} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: 8 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><span style={tag}>Sort code</span><input value={d.sortCode} onChange={set('sortCode')} inputMode="numeric" placeholder="12-34-56" style={{ ...input, fontFamily: mono }} /></div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><span style={tag}>Account number</span><input value={d.account} onChange={set('account')} inputMode="numeric" placeholder="12345678" style={{ ...input, fontFamily: mono }} /></div>
      </div>
      <span style={label}>Payment link (optional)</span>
      <input value={d.link} onChange={set('link')} placeholder="https://monzo.me/…" style={input} />
      <span style={note}>Once saved, players who haven't paid their entry can't pick until you confirm it.</span>
      <button disabled={busy} onClick={() => onSave(d)} style={{ ...btn(true, busy), height: 52 }}>{busy ? 'Saving…' : 'Save'}</button>
    </>
  );
}

// League finished: the pot (what's been collected) split between the winner(s). The admin pays and taps "I've paid";
// the winner then taps "Got it" on their Home screen.
function Payout({ L, m, act, busy }) {
  const winners = m.winners;
  const share = winners.length ? Math.floor(m.collected / winners.length) : 0;
  const [amounts, setAmounts] = useState(() => Object.fromEntries(winners.map((w, i) => [w.uid, ((i === 0 ? m.collected - share * (winners.length - 1) : share) / 100).toFixed(2)])));
  const names = winners.map((w) => w.name.split(' ')[0]).join(' & ');
  return (
    <div style={orangeCard}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={{ font: '500 13px Geist,sans-serif', color: ORANGE }}>League finished</span>
        <span style={{ font: '700 24px Geist,sans-serif' }}>{winners.length ? `${names} win${winners.length === 1 ? 's' : ''} ${gbp(m.collected)}` : 'No winner found'}</span>
      </div>
      <div>
        <div style={kv}><span>{m.entryCount} entries</span><b style={{ color: '#f5f5f4', fontWeight: 500 }}>{gbp(m.entries)}</b></div>
        <div style={kv}><span>Fines ({m.fineCount})</span><b style={{ color: '#f5f5f4', fontWeight: 500 }}>{gbp(m.fines)}</b></div>
        {m.outstanding > 0 && <div style={kv}><span>Still owed to you</span><b style={{ color: '#e5734d', fontWeight: 500 }}>−{gbp(m.outstanding)}</b></div>}
        <div style={{ ...kv, borderBottom: 0 }}><span>Collected, to pay out</span><b style={{ color: ORANGE, fontWeight: 600 }}>{gbp(m.collected)}</b></div>
      </div>
      {winners.length > 1 && <span style={note}>{winners.length} players went out in the same round, so the pot is split. Change the amounts if your league's rules say otherwise.</span>}
      {winners.map((w) => {
        const po = m.payouts.find((x) => x.user_id === w.uid);
        const pence = Math.round(parseFloat(amounts[w.uid] || '0') * 100);
        const status = !po ? null : po.received_at ? `${w.isMe ? 'You' : w.name.split(' ')[0]} confirmed ${gbp(po.amount)} received ✓`
          : po.queried_at ? `${w.name.split(' ')[0]} says it hasn't arrived yet` : `Sent ${gbp(po.amount)} · waiting for ${w.name.split(' ')[0]} to confirm`;
        return (
          <div key={w.uid} style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8, borderTop: '1px solid #222' }}>
            <span style={{ font: '500 14px Geist,sans-serif' }}>{w.name}{w.isMe ? ' (you)' : ''}</span>
            {status && <span style={{ ...sub, color: po.queried_at ? '#e5734d' : '#9a9a97' }}>{status}</span>}
            {!po?.received_at && (
              <div style={{ display: 'flex', gap: 8 }}>
                <input value={amounts[w.uid] ?? ''} inputMode="decimal" onChange={(e) => setAmounts({ ...amounts, [w.uid]: e.target.value.replace(/[^0-9.]/g, '') })} style={{ ...input, width: 110, fontFamily: mono }} />
                <button disabled={busy || pence < 1} style={{ ...btn(true, busy || pence < 1), flex: 1 }} onClick={() => act(() => payoutSent(L.id, w.uid, pence), w.isMe ? 'Saved' : `${w.name.split(' ')[0]} will be asked to confirm`)}>
                  {w.isMe ? 'Keep it, mark paid' : po ? `I've paid again` : `I've paid ${w.name.split(' ')[0]}`}
                </button>
              </div>
            )}
          </div>
        );
      })}
      <span style={note}>Ask the winner for their bank details in the chat. The app doesn't hold anyone's money.</span>
    </div>
  );
}
