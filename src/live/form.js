// Recent form for the fixtures screen: W/D/L from saved results, and how each letter is coloured. Hand-written.

/** Badge colours: green win, amber draw, red loss. */
export const FORM_STYLE = {
  W: { bg: '#15803d', fg: '#fff' },
  D: { bg: '#f59e0b', fg: '#111' },
  L: { bg: '#dc2626', fg: '#fff' },
};

/** One letter, in the shape the fixtures screen draws. */
export const formBadge = (r) => ({ r, border: 'transparent', ...FORM_STYLE[r] });

/**
 * Each team's last `n` results, oldest first: { 'Leeds United': ['W', 'L', 'W', 'D', 'W'], ... }.
 * Matches with no score yet (not played, postponed) don't count.
 */
export function teamForm(results, n = 5) {
  const form = {};
  const add = (team, mine, theirs) => (form[team] ||= []).push(mine > theirs ? 'W' : mine < theirs ? 'L' : 'D');
  const played = results.filter((f) => f.home_goals != null && f.away_goals != null);
  for (const f of played.sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff))) {
    add(f.home, f.home_goals, f.away_goals);
    add(f.away, f.away_goals, f.home_goals);
  }
  for (const team in form) form[team] = form[team].slice(-n);
  return form;
}
