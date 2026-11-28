# LMS v2

First working build of the "LMS v2" design from Claude Design (Premier League last-man-standing app).

## Run it

    npm install
    npm run dev        # http://localhost:5173
    npm run build      # static site in dist/, can be hosted anywhere

On a phone-sized screen it runs full screen. On a desktop it shows inside a phone frame, as in the design.

## Demo states

Open with `#home`, `#enter-game`, `#classic-table`, `#multi-life-table`, `#penalty-wheel`, `#league-chat`,
`#darts-cup` or `#darts-live`, or use `?preview=...&deadline=After+deadline&darts=In+progress`.
With no switch it starts on the Welcome screen. Demo join codes: OFF1CE, LIVES3, CUPF26.

## How it's built

- `design/` holds the original design files (`LMS v2.dc.html`, `support.js`).
- `tools/convert.mjs` turns the design into React: `src/View.jsx` (the screens), `src/hover.css` and
  `src/Game.jsx` (state and game rules). Re-run with `npm run generate` after the design changes.
- `src/main.jsx` and `src/global.css` are hand-written.

## What's not real yet

Everything is in-browser demo data. There is no backend, no accounts, no saved state (refresh resets it),
no real Stripe payments (the card form is a mock; use the "Use test card" button), no live fixtures or
results feed, and no real push notifications.
