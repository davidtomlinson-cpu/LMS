// Bottom tab bar (hand-written, replaces the design's placeholder shapes).
// Every tab shows a real icon and its label. The active tab's icon sits in an orange pill.
import React from 'react';

const ICONS = {
  home: <path d="M3.5 10.5 12 3.5l8.5 7V20a1 1 0 0 1-1 1H15v-6H9v6H4.5a1 1 0 0 1-1-1z" />,
  pick: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" fill="currentColor" /></>,
  fixtures: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  table: <><path d="M9 6.5h11M9 12h11M9 17.5h11" /><circle cx="4.75" cy="6.5" r="1.25" fill="currentColor" /><circle cx="4.75" cy="12" r="1.25" fill="currentColor" /><circle cx="4.75" cy="17.5" r="1.25" fill="currentColor" /></>,
};

const Icon = ({ k }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {ICONS[k]}
  </svg>
);

const IDLE = '#b4b4b0';

export default function TabBar({ tabs }) {
  return (
    <nav aria-label="Main" style={{
      position: 'absolute', left: 16, right: 16, bottom: 28, height: 76, borderRadius: 38, background: '#1c1c1c',
      border: '1px solid rgba(255,255,255,.1)', display: 'flex', alignItems: 'center', padding: '0 8px', zIndex: 9,
      boxShadow: '0 10px 30px rgba(0,0,0,.55)',
    }}>
      {tabs.map((t) => (
        <button key={t.key} onClick={t.onClick} aria-current={t.active ? 'page' : undefined} style={{
          flex: 1, height: 64, padding: 0, border: 0, background: 'transparent', cursor: 'pointer',
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4,
          color: t.active ? '#f5f5f4' : IDLE, font: '600 11.5px Geist,sans-serif', letterSpacing: '0.01em',
        }}>
          <span style={{
            width: 56, height: 32, borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: t.active ? '#ff5b1f' : 'transparent', color: t.active ? '#fff' : IDLE, transition: 'background .2s',
          }}><Icon k={t.key} /></span>
          <span>{t.label}</span>
        </button>
      ))}
    </nav>
  );
}
