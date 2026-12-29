# Feather Fighters Powered by AI Oli

Sign up with name and mobile, vote Yes or No for Friday and Saturday, see who is playing,
and track what you paid and what you owe. Court fee: 50 SAR per hour.

## Run locally
    npm start
Open http://127.0.0.1:8080. Without Supabase the app runs in **demo mode**: data stays in that
browser only, and the organiser PIN is `1234`.

## Share data between players (Supabase, free tier)
1. Create a project at https://supabase.com.
2. In **SQL Editor**, run `supabase/schema.sql`. (A project set up before miscellaneous expenses were added
   runs `supabase/add-misc.sql` once instead. To add player approval and payment editing, run
   `supabase/add-approval.sql` once. To add player removal, run `supabase/add-removal.sql` once.)
3. Run the PIN statement at the bottom of that file with your own long PIN. Do not commit the real PIN.
4. Copy the project URL and anon/publishable key into `config.js`, then commit and push.

## Publish so phones can install it
GitHub Pages is free for public repositories: **Settings > General > Change visibility > Public**,
then **Settings > Pages > Deploy from a branch > main / (root)**.
The app will be at https://md-oli123.github.io/feather-fighters-Powered-by-Oli/.

Install: Android Chrome menu > *Install app*; iPhone Safari > Share > *Add to Home Screen*.

## Weekly use
1. New players sign up and wait; the organiser approves them under **Organiser > New players**.
   (On a new project, approve the organiser's own player once in Supabase:
   `update ff_players set approved = true where mobile = '9665XXXXXXXX';`) Approved players vote Yes or No.
2. The organiser opens **Organiser**, saves the court hours and any miscellaneous expense for each day and records payments.
   **Organiser > Remove a player** signs a player out; their past games and payments are kept.
3. After the day passes, the court fee plus miscellaneous expense is split between that day's Yes voters.

## Known limitation
Sign-in is name plus mobile number with no verification. Anyone with the link can sign up and see
player names and numbers, and anyone who knows a player's name and number can sign in as them.
Share the link only with your group.

## Test
    npm test
