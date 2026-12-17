// Bottom tab bar (hand-written, replaces the design's placeholder shapes).
// A docked full-width bar: every tab shows a real icon and its label. The active tab is orange, with a marker on top.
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
const ORANGE = '#ff5b1f';

export default function TabBar({ tabs }) {
  return (
    <nav aria-label="Main" style={{
      position: 'absolute', left: 0, right: 0, bottom: 0, height: 88, background: '#161616',
      borderTop: '1px solid rgba(255,255,255,.1)', display: 'flex', alignItems: 'flex-start', padding: '0 8px 20px', zIndex: 9,
    }}>
      {tabs.map((t) => (
        <button key={t.key} onClick={t.onClick} aria-current={t.active ? 'page' : undefined} style={{
          flex: 1, height: 66, padding: 0, border: 0, background: 'transparent', cursor: 'pointer', position: 'relative',
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4,
          color: t.active ? ORANGE : IDLE, font: '600 11.5px Geist,sans-serif', letterSpacing: '0.01em', transition: 'color .2s',
        }}>
          <span style={{ position: 'absolute', top: 0, width: 28, height: 3, borderRadius: '0 0 2px 2px', background: t.active ? ORANGE : 'transparent' }} />
          <Icon k={t.key} />
          <span>{t.label}</span>
        </button>
      ))}
    </nav>
  );
}
