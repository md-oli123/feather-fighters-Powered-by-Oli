# Friday & Saturday Feather Fighters Badminton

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
- Each day's fee (hours x 50) is split equally between that day's "Yes" voters.
- A "Yes" vote means the player played. No vote means no charge.
- A day is charged once it has passed (Asia/Riyadh). Until then the share is an estimate.
- Voting is open up to and including the play day.
- Balance = payments - dues. Negative means the player owes money.
- Only the organiser (PIN) records court hours and payments.

## Sign-in
- Every sign-in requires a one-time code (`requestOtp` then `verifyOtp`). Never remember a login
  beyond `sessionStorage`.
- Server functions identify the player from the OTP login's phone claim, never from client input.

## Conventions
- UI content width is medium (`--width: 760px` in `styles.css`).
- Rules enforced in `LocalStore` must also be enforced in `schema.sql`, and the reverse.
- Render user text with `textContent` (the `el` helper), never `innerHTML`.
- When adding a file the app loads, add it to `SHELL` in `sw.js`.
- Never commit `.env` or `context.txt`, and never put secrets in `config.js`.
