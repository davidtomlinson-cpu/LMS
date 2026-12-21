# LMS v2

First working build of the "LMS v2" design from Claude Design (Premier League last-man-standing app).

## Run it

    npm install
    npm run dev        # http://localhost:5173
    npm run build      # static site in dist/, can be hosted anywhere

On a phone-sized screen it runs full screen. On a desktop it shows inside a phone frame, as in the design.

## Accounts and saved leagues

With no switch the app is the real game. Players sign up with a name, email and password (Supabase Auth), then
create a league (they're its admin) or join one with its 6-character code. Invites share a link
(`?join=CODE`) that opens the join screen with the code filled in. Everything is saved in the LMS Supabase project.

- **Gameweeks are the real Premier League ones.** The edge function's `sync` action copies fixtures and results from
  footballdata.io into the `gameweeks` and `fixtures` tables. Each gameweek's deadline is 90 minutes before its first
  kick-off. The app calls `sync` on load (cached, so it's cheap); `supabase/migrations/20261215230000_hourly_sync.sql`
  is an optional hourly cron so results settle even when nobody opens the app.
- **Picks** are for the open gameweek only, one team once per league, before the deadline and before that match kicks
  off. Other players' picks stay hidden until the deadline (enforced by row level security, not just the screen).
- **Settling**: once a gameweek's matches are done, `lms_settle_gameweek` marks every pick W/D/L. A draw, a loss or no
  pick costs a life. A postponed match (no score) counts as a survive. One player left, or everyone out in the same
  round, ends the league.
- **League admin** (`src/admin/LeagueAdmin.jsx`): on Home, tapping a league you're the admin of opens this screen, with
  the invite code and the spin code tools. Leagues you only play in open the table. The Table tab has no admin tools.
- **Penalty wheel** (`src/wheel/PenaltyWheel.jsx`): the admin opens it from the league admin screen, a player with a spin
  waiting from the card on Home (`src/wheel/SpinWaiting.jsx`), and anyone from the wheel button in the chat. After a deadline,
  anyone still in with no pick is a case. The admin sends them a spin code (a `?spin=CODE` link). The player enters
  the code and spins it themselves; only that player can use it, once. The server picks the outcome at random and
  saves it: lose a life, a random unused team from that gameweek, the lowest-placed unused team in the Premier League
  table, a £5 fine (keeps their place, £5 on the pot) or no action. Every result goes on the league's penalty wheel
  board, which everyone in the league can see. A missed pick nobody spins for before the results are in costs a life.
  The admin can also send any player still in (themselves included) a spin code at any time, with an optional
  reason ("Send a spin code" on the wheel screen). That spin counts for the gameweek open for picks when it's spun:
  a life comes off straight away, a random or bottom-club team replaces their pick and is locked in, a fine goes on
  the pot. One admin spin per player per gameweek.
- **Form** on the Fixtures tab: each team's last five Premier League results this season, oldest first, worked out from
  the saved results (`src/live/form.js`). Green win, amber draw, red loss.
- Leagues can be joined until their first gameweek's deadline.
- **League money** (`src/money/`, rules in `supabase/migrations/20261221220000_league_money.sql`): the app keeps the
  books, the money moves by bank transfer (Stripe's terms ban paid-entry prize pots, so no card payments). Everyone in
  a league with a fee owes an entry (the admin's own counts as paid). The admin adds bank details and/or a payment link
  on League admin > Payments; from then on a player's picks stay locked until the admin confirms their entry. Players
  see what they owe on Home, pay with the shown reference and tap "I've paid"; the admin confirms or says it hasn't
  arrived. Admins can fine anyone (a £5 penalty wheel result adds a fine by itself); fines go in the pot and don't lock
  picks. When the league finishes, the admin pays the winner(s) what's been collected, taps "I've paid", and the
  winner taps "Got it" on Home.
- **Gameweek chat** (`src/chat/GameweekChat.jsx`, opened from the chat card on the league table): each league has a
  separate chat for every gameweek, saved in `chat_messages` and visible only to that league's members (row level
  security). New messages and reactions arrive live through Supabase Realtime. Tap a message to reply to it or react
  with an emoji; the smiley adds emojis while typing and the camera sends a photo (shrunk in the browser, stored in the
  private `chat-photos` bucket, shown through short-lived links). Spin codes and penalty wheel results post into that
  gameweek's chat on their own (a trigger on `wheel_spins`).
- Still demo-only inside real leagues: the darts cup (hidden). Cup leagues
  currently play like Classic (no head-to-head draw yet).

Code: `src/auth/AuthGate.jsx` (sign-in), `src/backend/data.js` (queries), `src/RealGame.jsx` (swaps the demo data in
the generated `Game` for real data), `supabase/migrations/` (tables, security rules, the `lms_*` functions).

## Demo states

The original demo (in-browser data, nothing saved) is still there: open `#demo` for its Welcome screen, or
`#home`, `#enter-game`, `#classic-table`, `#multi-life-table`, `#penalty-wheel`, `#league-chat`,
`#darts-cup` or `#darts-live`, or use `?preview=...&deadline=After+deadline&darts=In+progress`.
Demo join codes: OFF1CE, LIVES3, CUPF26. Without the Supabase settings below the app always runs the demo.

## How it's built

- `design/` holds the original design files (`LMS v2.dc.html`, `support.js`).
- `tools/convert.mjs` turns the design into React: `src/View.jsx` (the screens), `src/hover.css` and
  `src/Game.jsx` (state and game rules). Re-run with `npm run generate` after the design changes.
- `src/main.jsx` and `src/global.css` are hand-written.

## What's not real yet

In the demo, everything is in-browser data. In the real game there are no payments (the demo's card form is a
mock), and no push notifications yet.

## Live fixtures and results

Open `#live-fixtures` for a search across the English leagues from the National League up (whichever leagues the
footballdata.io plan covers). Pick a league or search a team, then switch between Results and Fixtures.

The footballdata.io key never goes in the app. The app calls the Supabase edge function `lms-league-data`
(`supabase/functions/lms-league-data/index.ts`), which holds the key as the secret `FOOTBALLDATA_API_KEY` and caches
answers in the `league_cache` table (`supabase/schema.sql`): the league and team list for a day, results and fixtures
for 15 minutes. Callers can only ask for leagues and teams from that list, so the quota can't be run down with made-up
queries.

The app needs two build settings (Render > Environment, or `.env.local` for `npm run dev`):
`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the project's publishable key, which is public by design).
Without them the page says live data isn't set up yet.
