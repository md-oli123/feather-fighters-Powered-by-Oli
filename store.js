// Data access. SupabaseStore is shared by all players; LocalStore is a single-device demo.
import { todayISO, addDays, isPlayDay, normalizeMobile, cleanName } from './logic.js';
import { CONFIG } from './config.js';

const DB_KEY = 'ff.db';

class LocalStore {
  shared = false;

  #read() {
    const db = JSON.parse(localStorage.getItem(DB_KEY) || 'null')
      || { players: [], sessions: [], votes: [], payments: [] };
    // Data saved before approval and payment editing existed.
    db.players.forEach((p) => { p.approved ??= true; });
    db.payments.forEach((p, i) => { p.id ??= `old-${i}`; });
    return db;
  }

  #write(db) {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  }

  #player(db, token) {
    const player = db.players.find((p) => p.id === token);
    if (!player || player.removed) throw new Error('Please sign in again.');
    return player;
  }

  #admin(pin) {
    if (pin !== CONFIG.DEMO_ADMIN_PIN) throw new Error('Wrong organiser PIN.');
  }

  async signIn(name, mobile) {
    const number = normalizeMobile(mobile);
    const fullName = cleanName(name);
    if (!number) throw new Error('Enter a valid mobile number.');
    if (fullName.length < 3) throw new Error('Enter your full name.');
    const db = this.#read();
    let player = db.players.find((p) => p.mobile === number);
    if (player && player.name.toLowerCase() !== fullName.toLowerCase()) {
      throw new Error('This number is registered under a different name.');
    }
    if (player?.removed) {
      player.removed = false; // waits for approval again
      this.#write(db);
    }
    if (!player) {
      player = { id: crypto.randomUUID(), name: fullName, mobile: number, approved: false };
      db.players.push(player);
      this.#write(db);
    }
    return player.id;
  }

  async getState(token, pin) {
    const db = this.#read();
    const me = this.#player(db, token);
    if (pin) this.#admin(pin);
    if (!me.approved && !pin) {
      return { me: me.id, isAdmin: false, approved: false, players: [me], sessions: [], votes: [], payments: [] };
    }
    return {
      ...db,
      players: pin ? db.players : db.players.filter((p) => p.approved),
      payments: pin ? db.payments : db.payments.filter((p) => p.playerId === me.id),
      me: me.id,
      isAdmin: Boolean(pin),
      approved: me.approved,
    };
  }

  async vote(token, date, playing) {
    const db = this.#read();
    const me = this.#player(db, token);
    if (!me.approved) throw new Error('Waiting for organiser approval.');
    const today = todayISO();
    if (!isPlayDay(date) || date < today || date > addDays(today, 13)) {
      throw new Error('Voting is closed for that day.');
    }
    db.votes = db.votes.filter((v) => !(v.playerId === me.id && v.date === date));
    db.votes.push({ playerId: me.id, date, playing });
    this.#write(db);
  }

  async setHours(pin, date, hours, misc) {
    this.#admin(pin);
    if (!isPlayDay(date)) throw new Error('Choose a Friday or Saturday.');
    if (!(hours >= 0 && hours <= 24)) throw new Error('Hours must be between 0 and 24.');
    if (!(misc >= 0 && misc <= 100000)) throw new Error('Enter a valid miscellaneous amount.');
    const db = this.#read();
    db.sessions = db.sessions.filter((s) => s.date !== date);
    db.sessions.push({ date, hours, misc });
    this.#write(db);
  }

  async addPayment(pin, playerId, amount) {
    this.#admin(pin);
    if (!Number.isFinite(amount) || amount === 0) throw new Error('Enter an amount.');
    const db = this.#read();
    if (!db.players.some((p) => p.id === playerId)) throw new Error('Player not found.');
    db.payments.push({ id: crypto.randomUUID(), playerId, amount, date: todayISO() });
    this.#write(db);
  }

  async updatePayment(pin, id, amount) {
    this.#admin(pin);
    if (!Number.isFinite(amount)) throw new Error('Enter an amount.');
    const db = this.#read();
    const payment = db.payments.find((p) => String(p.id) === String(id));
    if (!payment) throw new Error('Payment not found.');
    if (amount === 0) db.payments = db.payments.filter((p) => p !== payment);
    else payment.amount = amount;
    this.#write(db);
  }

  async approve(pin, playerId) {
    this.#admin(pin);
    const db = this.#read();
    const player = db.players.find((p) => p.id === playerId && !p.removed);
    if (player) player.approved = true;
    this.#write(db);
  }

  async remove(pin, playerId) {
    this.#admin(pin);
    const db = this.#read();
    const player = db.players.find((p) => p.id === playerId);
    if (!player) return;
    const today = todayISO();
    db.votes = db.votes.filter((v) => v.playerId !== playerId || (v.playing && v.date < today));
    Object.assign(player, { approved: false, removed: true });
    const hasHistory = [...db.votes, ...db.payments].some((r) => r.playerId === playerId);
    if (!hasHistory) db.players = db.players.filter((p) => p !== player);
    this.#write(db);
  }
}

class SupabaseStore {
  shared = true;

  async #rpc(fn, args) {
    const res = await fetch(`${CONFIG.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: CONFIG.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    const text = await res.text();
    const body = text ? JSON.parse(text) : null;
    if (!res.ok) throw new Error(body?.message || 'Server error. Try again.');
    return body;
  }

  async signIn(name, mobile) {
    const number = normalizeMobile(mobile);
    if (!number) throw new Error('Enter a valid mobile number.');
    return this.#rpc('ff_sign_in', { p_name: cleanName(name), p_mobile: number });
  }

  getState(token, pin) {
    return this.#rpc('ff_get_state', { p_token: token, p_pin: pin || null });
  }

  vote(token, date, playing) {
    return this.#rpc('ff_vote', { p_token: token, p_date: date, p_playing: playing });
  }

  setHours(pin, date, hours, misc) {
    return this.#rpc('ff_set_hours', { p_pin: pin, p_date: date, p_hours: hours, p_misc: misc });
  }

  addPayment(pin, playerId, amount) {
    return this.#rpc('ff_add_payment', { p_pin: pin, p_player: playerId, p_amount: amount });
  }

  updatePayment(pin, id, amount) {
    return this.#rpc('ff_update_payment', { p_pin: pin, p_id: id, p_amount: amount });
  }

  approve(pin, playerId) {
    return this.#rpc('ff_approve', { p_pin: pin, p_player: playerId });
  }

  remove(pin, playerId) {
    return this.#rpc('ff_remove_player', { p_pin: pin, p_player: playerId });
  }
}

export const store = CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY
  ? new SupabaseStore()
  : new LocalStore();
