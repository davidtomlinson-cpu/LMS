// Shared styles for the money screens, in the design's style (see src/admin/LeagueAdmin.jsx).
export const ORANGE = '#ff5b1f';
export const card = { borderRadius: 24, background: '#1a1a1a', border: '1px solid rgba(255,255,255,.07)', padding: 18, display: 'flex', flexDirection: 'column', gap: 12 };
export const hotCard = { ...card, background: 'rgba(255,91,31,.08)', border: '1px solid rgba(255,91,31,.35)' };
export const orangeCard = { ...card, border: '1px solid rgba(255,91,31,.3)' };
export const title = { font: '600 16px Geist,sans-serif' };
export const sub = { font: '400 13px/1.45 Geist,sans-serif', color: '#9a9a97' };
export const tag = { font: '500 11px Geist,sans-serif', letterSpacing: '.06em', textTransform: 'uppercase', color: '#8d8d8a' };
export const note = { font: '400 12px/1.45 Geist,sans-serif', color: '#66665f' };
export const mono = "'Geist Mono',monospace";
export const btn = (primary, disabled) => ({
  height: 46, borderRadius: 14, border: primary && !disabled ? 0 : '1px solid rgba(255,255,255,.12)',
  background: disabled ? '#222' : primary ? ORANGE : 'transparent', color: disabled ? '#66665f' : primary ? '#fff' : '#f5f5f4',
  font: '600 14px Geist,sans-serif', cursor: disabled ? 'default' : 'pointer', padding: '0 16px',
});
export const pill = (kind) => ({
  height: 30, padding: '0 12px', borderRadius: 15, font: '600 12px Geist,sans-serif', display: 'inline-flex', alignItems: 'center',
  flex: 'none', cursor: kind === 'paid' ? 'default' : 'pointer',
  ...(kind === 'confirm' ? { background: ORANGE, color: '#fff', border: 0 }
    : kind === 'owes' ? { background: 'transparent', color: '#e5734d', border: '1px solid #5a2a20' }
      : { background: 'rgba(255,255,255,.06)', color: '#9a9a97', border: 0 }),
});
export const input = {
  height: 48, borderRadius: 14, background: '#111', border: '1.5px solid #262626', padding: '0 14px', width: '100%',
  font: '400 15px Geist,sans-serif', color: '#f5f5f4', outline: 'none',
};
export const backBtn = { width: 48, height: 48, borderRadius: 24, border: 0, background: '#1c1c1c', color: '#f5f5f4', font: '400 26px Geist,sans-serif', cursor: 'pointer', paddingBottom: 4, flex: 'none' };
export const kv = { display: 'flex', justifyContent: 'space-between', gap: 12, font: '400 14px Geist,sans-serif', color: '#9a9a97', padding: '9px 0', borderBottom: '1px solid #222' };
export const ini = (n) => n.replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).map((x) => x[0]).join('').slice(0, 2).toUpperCase() || '?';
export const ukTime = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
