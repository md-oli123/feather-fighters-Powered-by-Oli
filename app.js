import { RATE_PER_HOUR, todayISO, thisWeekend, votersOn, splitFee, ledger, courtFeeHalalas, dayCostHalalas, forecast } from './logic.js';
import { store } from './store.js';

const $ = (sel) => document.querySelector(sel);
const TOKEN_KEY = 'ff.token';

let token = localStorage.getItem(TOKEN_KEY);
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
const isWaiting = (p) => p.approved === false && !p.removed;
/** Approved players, plus removed ones whose past games and payments are kept. */
const hasAccount = (p) => p.approved !== false || p.removed;
const byName = (a, b) => a.name.localeCompare(b.name);
const sessionOn = (date) => state.sessions.find((s) => s.date === date) || { hours: 0, misc: 0 };
const miscSar = (misc) => sar(Math.round((misc || 0) * 100));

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
  // Not approved yet: only the waiting screen, unless the organiser PIN was entered.
  if (state.approved === false && !state.isAdmin) return show(true, true);
  render();
  show(true);
}

function show(signedIn, waiting = false) {
  $('#landing').hidden = signedIn;
  $('#pending').hidden = !waiting;
  $('#dashboard').hidden = !signedIn || waiting;
}

function signOut() {
  localStorage.removeItem(TOKEN_KEY);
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

  const next = forecast(state, state.me, mine.balance, weekend, today);
  $('#carry').textContent = carryText(mine.balance, next);

  $('#vote').replaceChildren(...weekend.map((date) => voteCard(date, today)));
  $('#lineups').replaceChildren(...weekend.map(lineup));
  renderHistory(mine);
  renderPayments();
  renderAdmin(rows, weekend);
}

function carryText(balance, { share, after }) {
  const now = balance > 0 ? `Your credit of ${sar(balance)}` : balance < 0 ? `You owe ${sar(-balance)} from earlier` : 'Your balance is zero';
  if (!share) return balance > 0 ? `${now} carries forward to your next game.` : `${now}.`;
  const result = after >= 0 ? `${sar(after)} credit left` : `${sar(-after)} to pay`;
  const used = balance > 0 ? `${now} will be used for this weekend` : now;
  return `${used}. Estimated share this weekend: ${sar(share)}. Result: ${result}.`;
}

function voteCard(date, today) {
  const voters = votersOn(state.votes, date);
  const myVote = state.votes.find((v) => v.playerId === state.me && v.date === date);
  const { hours, misc = 0 } = sessionOn(date);
  const total = dayCostHalalas({ hours, misc });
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
  if (total > 0) {
    const count = voters.length + (myVote?.playing || closed ? 0 : 1);
    const each = count ? Math.ceil(total / count) : 0;
    fee = hours > 0 ? `${hours} h court = ${sar(courtFeeHalalas(hours))}` : 'Court hours not booked yet';
    if (misc > 0) fee += ` + misc ${miscSar(misc)} = ${sar(total)}`;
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
  const shares = splitFee(dayCostHalalas(sessionOn(date)), voters);
  const players = voters.map((id) => state.players.find((p) => p.id === id))
    .filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));

  return el('article', { className: 'card' },
    el('h3', {}, fmtDate(date), el('span', { className: 'badge', textContent: `${players.length} playing` })),
    players.length
      ? el('ol', { className: 'people' }, ...players.map((p) => el('li', {},
        el('span', {},
          el('strong', { textContent: p.name }),
          el('a', { className: 'muted small', href: `tel:+${p.mobile}`, textContent: fmtMobile(p.mobile) })),
        el('span', { className: 'small', textContent: dayCostHalalas(sessionOn(date)) > 0 ? sar(shares.get(p.id)) : '' }),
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
    ['Day played', 'Players', 'Hours', 'Misc', 'Your share'],
    mine.played.map((d) => [fmtDate(d.date), d.players, d.hours, miscSar(d.misc), sar(d.share)]),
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

/** Shows what is already saved for the chosen date, so saving does not wipe it. */
function fillBooking() {
  const form = $('#hours-form');
  const saved = state.sessions.find((s) => s.date === form.date.value);
  form.hours.value = saved?.hours ?? '';
  form.misc.value = saved?.misc ?? 0;
}

function actionButton(label, className, action, success) {
  return el('button', {
    type: 'button',
    textContent: label,
    className,
    onclick: () => run(async () => {
      await action();
      await refresh();
    }, success),
  });
}

function renderWaiting() {
  const waiting = state.players.filter(isWaiting);
  $('#waiting-count').textContent = waiting.length ? `${waiting.length} waiting` : '';
  $('#waiting').replaceChildren(...(waiting.length
    ? waiting.map((p) => el('div', { className: 'line' },
      el('span', {}, el('strong', { textContent: p.name }), el('span', { className: 'muted small', textContent: ' ' + fmtMobile(p.mobile) })),
      actionButton('Approve', 'primary', () => store.approve(pin, p.id), `${p.name} approved`),
      actionButton('Reject', 'ghost', async () => {
        if (confirm(`Remove ${p.name}?`)) await store.remove(pin, p.id);
      }),
    ))
    : [el('p', { className: 'muted', textContent: 'No new players waiting.' })]));
}

/** Keeps the organiser's waiting list live without redrawing forms being typed in. */
async function checkNewPlayers() {
  if (!state?.isAdmin || document.hidden) return;
  const before = state;
  const fresh = await store.getState(token, pin);
  if (state !== before) return; // signed out or refreshed while waiting
  const waiting = (players) => players.filter(isWaiting);
  const key = (players) => waiting(players).map((p) => p.id).sort().join();
  if (key(fresh.players) === key(state.players)) return;
  const known = new Set(state.players.map((p) => p.id));
  const joined = waiting(fresh.players).filter((p) => !known.has(p.id));
  state.players = fresh.players;
  renderWaiting();
  if (joined.length) toast(`Waiting for approval: ${joined.map((p) => p.name).join(', ')}`);
}

function playerOption(p) {
  return el('option', { value: p.id, textContent: `${p.name} (${fmtMobile(p.mobile)})${p.removed ? ' - removed' : ''}` });
}

/** Player list of the removal folding section. */
function renderRemoval() {
  const select = $('#remove-player');
  const chosen = select.value;
  const players = state.players.filter((p) => p.approved !== false && p.id !== state.me).sort(byName);
  select.replaceChildren(el('option', { value: '', textContent: 'Choose a player' }), ...players.map(playerOption));
  select.value = players.some((p) => p.id === chosen) ? chosen : '';
}

/** Payments of the one player chosen in the folding section. */
function renderPaymentEditor() {
  const select = $('#edit-player');
  const chosen = select.value;
  const players = state.players.filter(hasAccount).sort(byName);
  select.replaceChildren(el('option', { value: '', textContent: 'Choose a player' }), ...players.map(playerOption));
  select.value = players.some((p) => p.id === chosen) ? chosen : '';

  const player = players.find((p) => p.id === select.value);
  if (!player) return $('#edit-payments').replaceChildren();
  const recent = state.payments.filter((p) => p.playerId === player.id)
    .sort((a, b) => b.date.localeCompare(a.date));
  $('#edit-payments').replaceChildren(...(recent.length
    ? recent.map((pay) => {
      const input = el('input', { type: 'number', step: '0.01', value: pay.amount, ariaLabel: `Amount paid by ${player.name} on ${fmtDate(pay.date)}` });
      return el('div', { className: 'line' },
        el('span', { textContent: fmtDate(pay.date) }),
        input,
        actionButton('Update', '', async () => {
          if (input.value === '') throw new Error('Enter an amount (0 removes the payment).');
          await store.updatePayment(pin, pay.id, Number(input.value));
        }, 'Payment updated'));
    })
    : [el('p', { className: 'muted', textContent: `No payments recorded for ${player.name}.` })]));
}

function renderAdmin(rows, weekend) {
  $('#admin-login').hidden = state.isAdmin;
  $('#admin-panel').hidden = !state.isAdmin;
  if (!state.isAdmin) return;
  renderWaiting();
  renderPaymentEditor();
  renderRemoval();

  const select = $('#pay-player');
  const chosen = select.value;
  const sorted = state.players.filter(hasAccount).sort(byName);
  select.replaceChildren(...sorted.map(playerOption));
  if (chosen) select.value = chosen;

  const dateInput = $('#hours-date');
  if (!dateInput.value) {
    dateInput.value = weekend[0];
    fillBooking();
  }

  $('#booked').replaceChildren(table(
    ['Day', 'Hours', 'Court fee', 'Misc', 'Total', 'Players'],
    [...state.sessions].sort((a, b) => b.date.localeCompare(a.date))
      .map((s) => [fmtDate(s.date), s.hours, sar(courtFeeHalalas(s.hours)), miscSar(s.misc), sar(dayCostHalalas(s)), votersOn(state.votes, s.date).length]),
    'Nothing booked yet.',
  ));
  $('#balances').replaceChildren(table(
    ['Player', 'Mobile', 'Paid', 'Dues', 'Balance', 'After weekend'],
    sorted.filter((p) => !p.removed || rows.get(p.id).balance !== 0).map((p) => {
      const r = rows.get(p.id);
      const { after } = forecast(state, p.id, r.balance, weekend, todayISO());
      return [p.removed ? `${p.name} (removed)` : p.name, fmtMobile(p.mobile), sar(r.paid), sar(r.due), sar(r.balance), sar(after)];
    }),
    'No players yet.',
  ));
}

$('#signup').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  run(async () => {
    token = await store.signIn(form.fullName.value, form.mobile.value);
    localStorage.setItem(TOKEN_KEY, token);
    form.reset();
    await refresh();
  });
});

$('#signout').addEventListener('click', signOut);

function unlock(event) {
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
    $('#organiser').open = true;
  });
}

$('#admin-login').addEventListener('submit', unlock);
$('#pending-login').addEventListener('submit', unlock);
$('#check-again').addEventListener('click', () => run(refresh));
$('#pending-signout').addEventListener('click', signOut);

$('#hours-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  run(async () => {
    await store.setHours(pin, form.date.value, Number(form.hours.value), Number(form.misc.value));
    await refresh();
  }, 'Booking saved');
});

$('#hours-date').addEventListener('change', fillBooking);
$('#edit-player').addEventListener('change', renderPaymentEditor);

$('#remove-button').addEventListener('click', () => {
  const player = state.players.find((p) => p.id === $('#remove-player').value);
  if (!player) return toast('Choose a player.');
  if (!confirm(`Remove ${player.name}? Their upcoming votes are cancelled. Past games and payments are kept.`)) return;
  run(async () => {
    await store.remove(pin, player.id);
    await refresh();
  }, `${player.name} removed`);
});

$('#pay-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  run(async () => {
    await store.addPayment(pin, form.player.value, Number(form.amount.value));
    form.amount.value = '';
    await refresh();
  }, 'Payment recorded');
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && token) run(refresh);
});

// Errors are ignored here: a brief loss of connection should not raise a message every time.
setInterval(() => checkNewPlayers().catch(() => {}), 10000);

$('#rate').textContent = RATE_PER_HOUR;
$('#demo-note').hidden = store.shared;

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js');

run(refresh);
