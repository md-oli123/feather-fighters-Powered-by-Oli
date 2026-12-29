# Friday & Saturday Feather Fighters Badminton

Sign up with name and mobile, confirm a one-time code (asked at every sign-in), vote Yes or No for Friday and Saturday, see who is playing,
and track what you paid and what you owe. Court fee: 50 SAR per hour.

## Run locally
    npm start
Open http://127.0.0.1:8080. Without Supabase the app runs in **demo mode**: data stays in that
browser only, the one-time code is shown on screen, and the organiser PIN is `1234`.

## Share data between players (Supabase, free tier)
1. Create a project at https://supabase.com.
2. In **SQL Editor**, run `supabase/schema.sql`.
3. Run the PIN statement at the bottom of that file with your own long PIN. Do not commit the real PIN.
4. In **Authentication > Sign In / Providers > Phone**, enable phone sign-in and connect an SMS
   provider (for example Twilio). SMS is paid per message, and some countries, including Saudi
   Arabia, may require a registered sender ID. Keep the provider's secrets in Supabase only.
5. Copy the project URL and anon/publishable key into `config.js`, then commit and push.

## Publish so phones can install it
GitHub Pages is free for public repositories: **Settings > General > Change visibility > Public**,
then **Settings > Pages > Deploy from a branch > main / (root)**.
The app will be at https://md-oli123.github.io/feather-fighters-Powered-by-Oli/.

Install: Android Chrome menu > *Install app*; iPhone Safari > Share > *Add to Home Screen*.

## Weekly use
1. Players vote Yes or No.
2. The organiser opens **Organiser**, saves the court hours for each day and records payments.
3. After the day passes, the fee is split between the Yes voters.

## Sign-in
Every sign-in needs a one-time code, and closing the app signs you out. Anyone with the link can
still sign up with their own number and then see player names and numbers, so share it only with
your group. Demo mode's on-screen code is for trying the app and gives no security.

## Test
    npm test
