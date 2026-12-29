import { RATE_PER_HOUR, todayISO, thisWeekend, votersOn, splitFee, ledger, courtFeeHalalas } from './logic.js';
import { store } from './store.js';

const $ = (sel) => document.querySelector(sel);
const TOKEN_KEY = 'ff.token';

// sessionStorage: closing the app signs you out, so the next visit needs a new code.
localStorage.removeItem(TOKEN_KEY); // drop sign-ins remembered by the earlier version
let token = sessionStorage.getItem(TOKEN_KEY);
let pending = null; // { name, mobile } waiting for its code
let pin = '';
let state = null;

/** Builds elements with text content only, so names can never inject HTML. */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== false));
  return node;
}

const sar = (halalas) => `${(halalas / 100).toFixed(2)} SAR`;
const fmtDate = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', {
  weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC',
});
const fmtMobile = (m) => '+' + m;
const hoursOn = (date) => state.sessions.find((s) => s.date === date)?.hours || 0;

let toastTimer;
function toast(message) {
  const box = $('#toast');
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 4000);
}

async function run(action, success) {
  try {
    await action();
    if (success) toast(success);
  } catch (error) {
    toast(error instanceof TypeError ? 'Cannot reach the server. Check your connection.' : error.message);
  }
}

async function refresh() {
  if (!token) return show(false);
  try {
    state = await store.getState(token, pin);
  } catch (error) {
    if (error.message === 'Please sign in again.') signOut();
    throw error;
  }
  render();
  show(true);
}

function show(signedIn) {
  $('#landing').hidden = signedIn;
  $('#dashboard').hidden = !signedIn;
}

function signOut() {
  sessionStorage.removeItem(TOKEN_KEY);
  resetSignIn();
  token = null;
  pin = '';
  state = null;
  show(false);
}

function render() {
  const today = todayISO();
  const rows = ledger(state, today);
  const me = state.players.find((p) => p.id === state.me);
  const mine = rows.get(state.me);
  const weekend = thisWeekend(today);

  $('#hello').textContent = `Hi, ${me.name}`;
  $('#my-mobile').textContent = fmtMobile(me.mobile);
  $('#paid').textContent = sar(mine.paid);
  $('#dues').textContent = sar(mine.due);
  $('#balance').textContent = sar(Math.abs(mine.balance));
  $('#balance-label').textContent = mine.balance < 0 ? 'You owe' : 'Credit';
  $('#balance-card').className = 'stat ' + (mine.balance < 0 ? 'owe' : 'ok');

  $('#vote').replaceChildren(...weekend.map((date) => voteCard(date, today)));
  $('#lineups').replaceChildren(...weekend.map(lineup));
  renderHistory(mine);
  renderPayments();
  renderAdmin(rows, weekend);
}

function voteCard(date, today) {
  const voters = votersOn(state.votes, date);
  const myVote = state.votes.find((v) => v.playerId === state.me && v.date === date);
  const hours = hoursOn(date);
  const closed = date < today;

  const button = (label, playing) => el('button', {
    type: 'button',
    textContent: label,
    disabled: closed,
    className: 'choice' + (myVote?.playing === playing ? ' selected' : ''),
    ariaPressed: String(myVote?.playing === playing),
    onclick: () => run(async () => {
      await store.vote(token, date, playing);
      await refresh();
    }, `Saved: ${playing ? 'playing' : 'not playing'} on ${fmtDate(date)}`),
  });

  let fee = 'Court hours not booked yet';
  if (hours > 0) {
    const count = voters.length + (myVote?.playing || closed ? 0 : 1);
    const each = count ? Math.ceil(courtFeeHalalas(hours) / count) : 0;
    fee = `${hours} h court = ${sar(courtFeeHalalas(hours))}`;
    if (count) fee += myVote?.playing
      ? ` · your share about ${sar(each)}`
      : ` · ${closed ? 'share' : 'share if you join'} about ${sar(each)}`;
  }

  return el('article', { className: 'card' },
    el('h3', { textContent: fmtDate(date) }),
    el('p', { className: 'muted', textContent: closed ? 'Voting closed' : 'Want to play?' }),
    el('div', { className: 'choices' }, button('Yes', true), button('No', false)),
    el('p', { className: 'muted small', textContent: fee }),
  );
}

function lineup(date) {
  const voters = votersOn(state.votes, date);
  const shares = splitFee(hoursOn(date), voters);
  const players = voters.map((id) => state.players.find((p) => p.id === id))
    .filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));

  return el('article', { className: 'card' },
    el('h3', {}, fmtDate(date), el('span', { className: 'badge', textContent: `${players.length} playing` })),
    players.length
      ? el('ol', { className: 'people' }, ...players.map((p) => el('li', {},
        el('span', {},
          el('strong', { textContent: p.name }),
          el('a', { className: 'muted small', href: `tel:+${p.mobile}`, textContent: fmtMobile(p.mobile) })),
        el('span', { className: 'small', textContent: hoursOn(date) > 0 ? sar(shares.get(p.id)) : '' }),
      )))
      : el('p', { className: 'muted', textContent: 'No one has voted yes yet.' }),
  );
}

function table(headings, rows, empty) {
  if (!rows.length) return el('p', { className: 'muted', textContent: empty });
  return el('div', { className: 'scroll' }, el('table', {},
    el('thead', {}, el('tr', {}, ...headings.map((h) => el('th', { textContent: h })))),
    el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', { textContent: c }))))),
  ));
}

function renderHistory(mine) {
  $('#history').replaceChildren(table(
    ['Day played', 'Players', 'Hours', 'Your share'],
    mine.played.map((d) => [fmtDate(d.date), d.players, d.hours, sar(d.share)]),
    'No charged games yet. A day is charged after it has passed.',
  ));
}

function renderPayments() {
  const own = state.payments.filter((p) => p.playerId === state.me)
    .sort((a, b) => b.date.localeCompare(a.date));
  $('#payments').replaceChildren(table(
    ['Date', 'Amount'],
    own.map((p) => [fmtDate(p.date), sar(Math.round(p.amount * 100))]),
    'No payments recorded yet.',
  ));
}

function renderAdmin(rows, weekend) {
  $('#admin-login').hidden = state.isAdmin;
  $('#admin-panel').hidden = !state.isAdmin;
  if (!state.isAdmin) return;

  const select = $('#pay-player');
  const chosen = select.value;
  const sorted = [...state.players].sort((a, b) => a.name.localeCompare(b.name));
  select.replaceChildren(...sorted.map((p) => el('option', { value: p.id, textContent: `${p.name} (${fmtMobile(p.mobile)})` })));
  if (chosen) select.value = chosen;

  const dateInput = $('#hours-date');
  if (!dateInput.value) dateInput.value = weekend[0];

  $('#booked').replaceChildren(table(
    ['Day', 'Hours', 'Fee', 'Players'],
    [...state.sessions].sort((a, b) => b.date.localeCompare(a.date))
      .map((s) => [fmtDate(s.date), s.hours, sar(courtFeeHalalas(s.hours)), votersOn(state.votes, s.date).length]),
    'No court hours booked yet.',
  ));
  $('#balances').replaceChildren(table(
    ['Player', 'Mobile', 'Paid', 'Dues', 'Balance'],
    sorted.map((p) => {
      const r = rows.get(p.id);
      return [p.name, fmtMobile(p.mobile), sar(r.paid), sar(r.due), sar(r.balance)];
    }),
    'No players yet.',
  ));
}

function resetSignIn() {
  pending = null;
  $('#otp').reset();
  $('#otp').hidden = true;
  $('#signup').hidden = false;
}

async function sendCode() {
  const { demoCode } = await store.requestOtp(pending.name, pending.mobile);
  $('#signup').hidden = true;
  $('#otp').hidden = false;
  $('#otp-info').textContent = demoCode
    ? `Demo mode sends no SMS. Your code is ${demoCode}.`
    : `We sent a code by SMS to ${pending.mobile}.`;
  $('#otp').code.focus();
}

$('#signup').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  pending = { name: form.fullName.value, mobile: form.mobile.value };
  run(sendCode);
});

$('#otp').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  run(async () => {
    token = await store.verifyOtp(pending.name, pending.mobile, form.code.value.trim());
    sessionStorage.setItem(TOKEN_KEY, token);
    resetSignIn();
    $('#signup').reset();
    await refresh();
  });
});

$('#resend').addEventListener('click', () => run(sendCode, 'New code requested'));
$('#change-number').addEventListener('click', resetSignIn);

$('#signout').addEventListener('click', signOut);

$('#admin-login').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  run(async () => {
    pin = form.pin.value;
    try {
      await refresh();
    } catch (error) {
      pin = '';
      throw error;
    }
    form.reset();
  });
});

$('#hours-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  run(async () => {
    await store.setHours(token, pin, form.date.value, Number(form.hours.value));
    await refresh();
  }, 'Court hours saved');
});

$('#pay-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  run(async () => {
    await store.addPayment(token, pin, form.player.value, Number(form.amount.value));
    form.amount.value = '';
    await refresh();
  }, 'Payment recorded');
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && token) run(refresh);
});

$('#rate').textContent = RATE_PER_HOUR;
$('#demo-note').hidden = store.shared;

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js');

run(refresh);
