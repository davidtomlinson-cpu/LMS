import React from 'react';
import { createRoot } from 'react-dom/client';
import Game from './Game.jsx';
import LiveFixtures from './live/LiveFixtures.jsx';
import AuthGate from './auth/AuthGate.jsx';
import { configured } from './backend/data.js';
import './global.css';

// With no switch, the app is the real game: sign in, then your saved leagues (src/auth/, src/RealGame.jsx).
//
// Demo switches from the design (in-browser demo data, nothing saved). Two ways to set them:
//   ?preview=Home&deadline=After+deadline&darts=In+progress
//   #demo, #home, #enter-game, #classic-table, #multi-life-table, #penalty-wheel, #league-chat, #darts-cup, #darts-live
// preview: Welcome | Home | Enter game | Multi-life table | Classic table | Penalty wheel | League chat | Darts cup
const HASH = {
  demo: 'Welcome', home: 'Home', 'enter-game': 'Enter game', 'classic-table': 'Classic table', 'multi-life-table': 'Multi-life table',
  'penalty-wheel': 'Penalty wheel', 'league-chat': 'League chat', 'darts-cup': 'Darts cup', 'darts-live': 'Darts cup',
};
const q = new URLSearchParams(location.search);
const h = location.hash.slice(1);
const isDemoHash = (x) => Object.hasOwn(HASH, x);
const demo = !configured || q.has('preview') || isDemoHash(h);
const props = {
  preview: q.get('preview') || HASH[h] || 'Welcome',
  deadline: q.get('deadline') || 'Before deadline',
  darts: q.get('darts') || (h === 'darts-live' ? 'In progress' : 'Entries open'),
};

const root = createRoot(document.getElementById('root'));
// #live-fixtures opens the live fixtures and results search (real data, see src/live/).
const mount = () =>
  root.render(h === 'live-fixtures' ? <LiveFixtures /> : demo ? <Game key={location.hash} {...props} /> : <AuthGate />);
mount();
// Demo links switch screens by hash. Supabase's sign-in links also arrive with a #access_token=… hash: leave those.
addEventListener('hashchange', () => {
  const next = location.hash.slice(1);
  if (next === 'live-fixtures' || isDemoHash(next) || h === 'live-fixtures' || isDemoHash(h)) location.reload();
});
