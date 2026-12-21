// The league admin screen: invite players, payments (src/money/LeagueMoney.jsx) and penalty wheel spin codes. Hand-written, not generated, in the
// design's style. Home > My Leagues opens it for leagues you're the admin of; everyone else's leagues open the table.
import React from 'react';

const ORANGE = '#ff5b1f';
const card = { borderRadius: 24, background: '#1a1a1a', border: '1px solid rgba(255,91,31,.3)', padding: 18, display: 'flex', flexDirection: 'column', gap: 14 };
const title = { font: '600 16px Geist,sans-serif' };
const sub = { font: '400 13px/1.45 Geist,sans-serif', color: '#9a9a97' };
const btn = (primary) => ({
  height: 46, borderRadius: 14, border: primary ? 0 : '1px solid rgba(255,255,255,.1)', background: primary ? ORANGE : 'transparent',
  color: primary ? '#fff' : '#f5f5f4', font: '600 14px Geist,sans-serif', cursor: 'pointer',
});

export default function LeagueAdmin({ v }) {
  return (
    <div style={{ padding: '6px 22px 0', display: 'flex', flexDirection: 'column', gap: 22, animation: 'rise .3s' }}>
      <button onClick={v.goHome} aria-label="Back to Home" style={{ width: 48, height: 48, borderRadius: 24, border: 0, background: '#1c1c1c', color: '#f5f5f4', font: '400 26px Geist,sans-serif', cursor: 'pointer', paddingBottom: 4 }}>‹</button>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span style={{ font: '500 15px Geist,sans-serif', color: ORANGE }}>League admin · {v.L.round}</span>
        <span style={{ font: '700 36px/1.08 Geist,sans-serif', letterSpacing: '-0.025em' }}>{v.L.name}</span>
      </div>

      <div style={card}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={title}>Invite players</span>
          <span style={sub}>Send your players this code or the invite link.</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6,1fr)', gap: 6 }}>
          {v.codeChars.map((c, i) => (
            <span key={i} style={{ height: 50, borderRadius: 12, background: '#242424', display: 'flex', alignItems: 'center', justifyContent: 'center', font: "600 22px 'Geist Mono',monospace" }}>{c}</span>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button style={btn(false)} onClick={v.copyCode}>Copy code</button>
          <button style={btn(true)} onClick={v.shareCode}>Share invite</button>
        </div>
      </div>

      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 44, height: 44, borderRadius: 22, background: 'conic-gradient(#ff5b1f 0 72deg,#262626 72deg 144deg,#b8400f 144deg 216deg,#1c1c1c 216deg 288deg,#3a3a3a 288deg)', flex: 'none', border: '3px solid #222' }} />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span style={title}>{v.wheelTitle}</span>
            <span style={sub}>{v.wheelSub}</span>
          </div>
        </div>
        <button style={btn(true)} onClick={v.goWheel}>{v.wheelCta}</button>
      </div>

      {v.goMoney && (
        <div style={v.moneyHot ? card : { ...card, border: '1px solid rgba(255,255,255,.07)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span style={title}>{v.moneyTitle}</span>
            <span style={sub}>{v.moneySub}</span>
          </div>
          <button style={btn(!!v.moneyHot)} onClick={v.goMoney}>{v.moneyCta}</button>
        </div>
      )}

      <button style={{ ...btn(false), height: 56, borderRadius: 18, font: '600 15px Geist,sans-serif' }} onClick={v.goTable}>View league table</button>
    </div>
  );
}
