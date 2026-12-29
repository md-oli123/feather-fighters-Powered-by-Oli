// Pure rules: dates, mobile numbers and dues. No DOM or storage here.
export const RATE_PER_HOUR = 50; // SAR
export const TIME_ZONE = 'Asia/Riyadh';

const DAY_MS = 86400000;

export function todayISO(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

export function addDays(iso, days) {
  return new Date(Date.parse(iso + 'T00:00:00Z') + days * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = Sunday ... 5 = Friday, 6 = Saturday */
export function weekday(iso) {
  return new Date(iso + 'T00:00:00Z').getUTCDay();
}

export function isPlayDay(iso) {
  const d = weekday(iso);
  return d === 5 || d === 6;
}

/** The current weekend if today is Friday or Saturday, otherwise the next one. */
export function thisWeekend(today) {
  const d = weekday(today);
  const friday = addDays(today, d === 6 ? -1 : (5 - d + 7) % 7);
  return [friday, addDays(friday, 1)];
}

/** Returns digits with country code, or null if invalid. 05XXXXXXXX is read as Saudi. */
export function normalizeMobile(input) {
  let s = String(input).replace(/[\s\-()]/g, '');
  if (!/^\+?\d+$/.test(s)) return null;
  s = s.replace(/^\+/, '').replace(/^00/, '');
  if (/^05\d{8}$/.test(s)) s = '966' + s.slice(1);
  else if (/^5\d{8}$/.test(s)) s = '966' + s;
  return /^[1-9]\d{7,14}$/.test(s) ? s : null;
}

export function cleanName(input) {
  return String(input).trim().replace(/\s+/g, ' ');
}

export function votersOn(votes, date) {
  return votes.filter((v) => v.date === date && v.playing).map((v) => v.playerId).sort();
}

export function courtFeeHalalas(hours) {
  return Math.round(hours * RATE_PER_HOUR * 100);
}

/** Everything to be shared for one day: court fee plus miscellaneous expenses. */
export function dayCostHalalas({ hours = 0, misc = 0 } = {}) {
  return courtFeeHalalas(hours) + Math.round(misc * 100);
}

/**
 * Splits one day's cost equally between its voters. Works in halalas so the
 * shares always add up to the exact fee.
 */
export function splitFee(total, voterIds) {
  const shares = new Map();
  if (!voterIds.length) return shares;
  const base = Math.floor(total / voterIds.length);
  const extra = total - base * voterIds.length;
  [...voterIds].sort().forEach((id, i) => shares.set(id, base + (i < extra ? 1 : 0)));
  return shares;
}

/** A day is charged once it has passed. Returns paid/due/balance per player in halalas. */
export function ledger({ players, sessions, votes, payments }, today) {
  const rows = new Map(players.map((p) => [p.id, { paid: 0, due: 0, balance: 0, played: [] }]));
  for (const session of sessions) {
    const total = dayCostHalalas(session);
    if (session.date >= today || !(total > 0)) continue;
    const voters = votersOn(votes, session.date);
    for (const [id, share] of splitFee(total, voters)) {
      const row = rows.get(id);
      if (!row) continue;
      row.due += share;
      row.played.push({ date: session.date, share, players: voters.length, hours: session.hours, misc: session.misc || 0 });
    }
  }
  for (const pay of payments) {
    const row = rows.get(pay.playerId);
    if (row) row.paid += Math.round(pay.amount * 100);
  }
  for (const row of rows.values()) {
    row.balance = row.paid - row.due;
    row.played.sort((a, b) => b.date.localeCompare(a.date));
  }
  return rows;
}

/**
 * What the player's balance will be after the given days, which are not charged yet.
 * Credit (or debt) carries over; only days the player voted Yes for count.
 */
export function forecast({ sessions, votes }, playerId, balance, dates, today) {
  let share = 0;
  for (const date of dates) {
    if (date < today) continue; // already in the balance
    const total = dayCostHalalas(sessions.find((s) => s.date === date));
    share += splitFee(total, votersOn(votes, date)).get(playerId) || 0;
  }
  return { share, after: balance - share };
}
