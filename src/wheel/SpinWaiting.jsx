// Home's "penalty spin waiting" cards: one per league where you have a spin to do. Opens the wheel screen, where you
// enter the code your admin sent. Hand-written, not generated.
import React from 'react';

export default function SpinWaiting({ spins }) {
  if (!spins?.length) return null;
  return spins.map((x) => (
    <div key={x.key} style={{ borderRadius: 24, background: 'rgba(255,91,31,.08)', border: '1px solid rgba(255,91,31,.35)', padding: '16px 12px 16px 18px', display: 'flex', alignItems: 'center', gap: 12 }}>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={{ font: '600 15px Geist,sans-serif' }}>You have a penalty spin</span>
        <span style={{ font: '400 13px/1.4 Geist,sans-serif', color: '#9a9a97' }}>{x.league} · {x.ready ? 'enter your spin code' : `waiting for a code from ${x.adminName}`}</span>
      </div>
      <button onClick={x.open} style={{ height: 46, padding: '0 18px', borderRadius: 14, border: 0, background: '#ff5b1f', color: '#fff', font: '600 15px Geist,sans-serif', cursor: 'pointer', flex: 'none' }}>{x.ready ? 'Spin' : 'View'}</button>
    </div>
  ));
}
