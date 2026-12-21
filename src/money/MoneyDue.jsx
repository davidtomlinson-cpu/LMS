// Home's money cards: what you owe in each league (entry fee, fines), and a "the admin says they've paid you the pot"
// card for winners. Hand-written, not generated. Built in RealGame.renderVals (v.myDues).
import React from 'react';
import { btn, hotCard, sub } from './ui.js';

export default function MoneyDue({ items }) {
  if (!items?.length) return null;
  return items.map((x) => x.payout ? (
    <div key={x.key} style={hotCard}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={{ font: '600 15px Geist,sans-serif' }}>{x.adminName} says they've sent you {x.amount}</span>
        <span style={sub}>{x.league} winnings. Check your bank, then confirm so the league can close.</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <button style={btn(false)} onClick={x.onNot}>Not arrived</button>
        <button style={btn(true)} onClick={x.onGot}>Got it</button>
      </div>
    </div>
  ) : (
    <div key={x.key} style={{ ...hotCard, flexDirection: 'row', alignItems: 'center', padding: '16px 12px 16px 18px' }}>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={{ font: '600 15px Geist,sans-serif' }}>{x.league} · you owe {x.amount}</span>
        <span style={{ font: '400 13px/1.4 Geist,sans-serif', color: '#9a9a97' }}>{x.text}</span>
      </div>
      <button onClick={x.open} style={{ ...btn(!x.claimed), height: 46, flex: 'none', font: '600 15px Geist,sans-serif' }}>{x.claimed ? 'View' : 'Pay'}</button>
    </div>
  ));
}
