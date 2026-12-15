import React from 'react';
import { createRoot } from 'react-dom/client';
import Game from './Game.jsx';
import LiveFixtures from './live/LiveFixtures.jsx';
import './global.css';

// Demo switches from the design. Two ways to set them:
//   ?preview=Home&deadline=After+deadline&darts=In+progress
//   #home, #enter-game, #classic-table, #multi-life-table, #penalty-wheel, #league-chat, #darts-cup, #darts-live
// preview: Welcome | Home | Enter game | Multi-life table | Classic table | Penalty wheel | League chat | Darts cup
const HASH = {
  home: 'Home', 'enter-game': 'Enter game', 'classic-table': 'Classic table', 'multi-life-table': 'Multi-life table',
  'penalty-wheel': 'Penalty wheel', 'league-chat': 'League chat', 'darts-cup': 'Darts cup', 'darts-live': 'Darts cup',
};
const q = new URLSearchParams(location.search);
const h = location.hash.slice(1);
const props = {
  preview: q.get('preview') || HASH[h] || 'Welcome',
  deadline: q.get('deadline') || 'Before deadline',
  darts: q.get('darts') || (h === 'darts-live' ? 'In progress' : 'Entries open'),
};

const root = createRoot(document.getElementById('root'));
// #live-fixtures opens the live fixtures and results search (real data, see src/live/).
const mount = () => root.render(h === 'live-fixtures' ? <LiveFixtures /> : <Game key={location.hash} {...props} />);
mount();
addEventListener('hashchange', () => location.reload());
