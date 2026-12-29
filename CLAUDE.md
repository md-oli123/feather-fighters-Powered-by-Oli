# Feather Fighters Powered by AI Oli

Installable PWA for a weekend badminton group: sign-up, voting, player lists and dues.
Plain HTML, CSS and ES modules. No build step, no runtime dependencies.

## Commands
- `npm start` - serve at http://127.0.0.1:8080
- `npm test` - rule tests (`tests/logic.test.js`)
- `npm run icons` - regenerate `icons/`

## Files
| File | Purpose |
|---|---|
| `logic.js` | Pure rules: dates, mobile numbers, fee split, balances |
| `store.js` | `SupabaseStore` (shared) and `LocalStore` (demo) with the same methods |
| `app.js` | UI rendering and events |
| `config.js` | Public settings (Supabase URL and anon key) |
| `supabase/schema.sql` | Tables and server functions |
| `sw.js`, `manifest.webmanifest` | PWA |

## Business rules
- Court fee is 50 SAR per hour.
- Each day's cost (hours x 50, plus miscellaneous expense) is split equally between that day's "Yes" voters.
- A "Yes" vote means the player played. No vote means no charge.
- A day is charged once it has passed (Asia/Riyadh). Until then the share is an estimate.
- Voting is open up to and including the play day.
- Balance = payments - dues. Negative means the player owes money.
- Balance carries forward: credit is used by later games automatically. `forecast` previews the weekend.
- New players are pending until the organiser approves them: no voting and no other players' data.
- The organiser can change a recorded payment (folding section, chosen player only); 0 removes it.
- The organiser can remove a player: upcoming votes are dropped, past games and payments are kept
  (others' dues must not change). Signing up again needs a new approval.
- Only the organiser (PIN) records court hours, miscellaneous expenses and payments.

## Sign-in
- Name plus mobile number only. No one-time code (owner's decision).
- The server returns a per-player token, which the app keeps in `localStorage`.

## Conventions
- UI content width is medium (`--width: 760px` in `styles.css`).
- Rules enforced in `LocalStore` must also be enforced in `schema.sql`, and the reverse.
- Render user text with `textContent` (the `el` helper), never `innerHTML`.
- When adding a file the app loads, add it to `SHELL` in `sw.js`.
- Never commit `.env` or `context.txt`, and never put secrets in `config.js`.
