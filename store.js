// Data access. SupabaseStore is shared by all players; LocalStore is a single-device demo.
// Every sign-in goes through requestOtp() then verifyOtp().
import { todayISO, addDays, isPlayDay, normalizeMobile, cleanName } from './logic.js';
import { CONFIG } from './config.js';

const DB_KEY = 'ff.db';
const OTP_LIFETIME_MS = 5 * 60 * 1000;
const OTP_ATTEMPTS = 5;

function checkDetails(name, mobile) {
  const number = normalizeMobile(mobile);
  const fullName = cleanName(name);
  if (!number) throw new Error('Enter a valid mobile number.');
  if (fullName.length < 3) throw new Error('Enter your full name.');
  return { number, fullName };
}

class LocalStore {
  shared = false;
  #otp = null;

  #read() {
    return JSON.parse(localStorage.getItem(DB_KEY) || 'null')
      || { players: [], sessions: [], votes: [], payments: [] };
  }

  #write(db) {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  }

  #player(db, token) {
    const player = db.players.find((p) => p.id === token);
    if (!player) throw new Error('Please sign in again.');
    return player;
  }

  #admin(pin) {
    if (pin !== CONFIG.DEMO_ADMIN_PIN) throw new Error('Wrong organiser PIN.');
  }

  #checkName(db, number, fullName) {
    const player = db.players.find((p) => p.mobile === number);
    if (player && player.name.toLowerCase() !== fullName.toLowerCase()) {
      throw new Error('This number is registered under a different name.');
    }
    return player;
  }

  async requestOtp(name, mobile) {
    const { number, fullName } = checkDetails(name, mobile);
    this.#checkName(this.#read(), number, fullName);
    const [random] = crypto.getRandomValues(new Uint32Array(1));
    const code = String(random % 1000000).padStart(6, '0');
    this.#otp = { number, code, expires: Date.now() + OTP_LIFETIME_MS, attempts: OTP_ATTEMPTS };
    return { demoCode: code }; // no SMS in demo mode
  }

  async verifyOtp(name, mobile, code) {
    const { number, fullName } = checkDetails(name, mobile);
    const otp = this.#otp;
    if (!otp || otp.number !== number || Date.now() > otp.expires || otp.attempts < 1) {
      throw new Error('Code expired. Request a new one.');
    }
    if (code !== otp.code) {
      otp.attempts -= 1;
      throw new Error('Wrong code.');
    }
    this.#otp = null;
    const db = this.#read();
    let player = this.#checkName(db, number, fullName);
    if (!player) {
      player = { id: crypto.randomUUID(), name: fullName, mobile: number };
      db.players.push(player);
      this.#write(db);
    }
    return player.id;
  }

  async getState(token, pin) {
    const db = this.#read();
    const me = this.#player(db, token);
    if (pin) this.#admin(pin);
    return {
      ...db,
      payments: pin ? db.payments : db.payments.filter((p) => p.playerId === me.id),
      me: me.id,
      isAdmin: Boolean(pin),
    };
  }

  async vote(token, date, playing) {
    const db = this.#read();
    const me = this.#player(db, token);
    const today = todayISO();
    if (!isPlayDay(date) || date < today || date > addDays(today, 13)) {
      throw new Error('Voting is closed for that day.');
    }
    db.votes = db.votes.filter((v) => !(v.playerId === me.id && v.date === date));
    db.votes.push({ playerId: me.id, date, playing });
    this.#write(db);
  }

  async setHours(token, pin, date, hours) {
    this.#player(this.#read(), token);
    this.#admin(pin);
    if (!isPlayDay(date)) throw new Error('Choose a Friday or Saturday.');
    if (!(hours >= 0 && hours <= 24)) throw new Error('Hours must be between 0 and 24.');
    const db = this.#read();
    db.sessions = db.sessions.filter((s) => s.date !== date);
    db.sessions.push({ date, hours });
    this.#write(db);
  }

  async addPayment(token, pin, playerId, amount) {
    const db = this.#read();
    this.#player(db, token);
    this.#admin(pin);
    if (!Number.isFinite(amount) || amount === 0) throw new Error('Enter an amount.');
    this.#player(db, playerId);
    db.payments.push({ playerId, amount, date: todayISO() });
    this.#write(db);
  }
}

class SupabaseStore {
  shared = true;

  async #post(path, payload, token) {
    const headers = { apikey: CONFIG.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(CONFIG.SUPABASE_URL + path, {
      method: 'POST', headers, body: JSON.stringify(payload),
    });
    const text = await res.text();
    const body = text ? JSON.parse(text) : null;
    if (!res.ok) {
      if (token && res.status === 401) throw new Error('Please sign in again.');
      throw new Error(body?.message || body?.msg || 'Server error. Try again.');
    }
    return body;
  }

  #rpc(token, fn, args) {
    return this.#post(`/rest/v1/rpc/${fn}`, args, token);
  }

  async requestOtp(name, mobile) {
    const { number } = checkDetails(name, mobile);
    await this.#post('/auth/v1/otp', { phone: '+' + number, create_user: true });
    return {};
  }

  async verifyOtp(name, mobile, code) {
    const { number, fullName } = checkDetails(name, mobile);
    const session = await this.#post('/auth/v1/verify', { type: 'sms', phone: '+' + number, token: code });
    await this.#rpc(session.access_token, 'ff_sign_in', { p_name: fullName });
    return session.access_token;
  }

  getState(token, pin) {
    return this.#rpc(token, 'ff_get_state', { p_pin: pin || null });
  }

  vote(token, date, playing) {
    return this.#rpc(token, 'ff_vote', { p_date: date, p_playing: playing });
  }

  setHours(token, pin, date, hours) {
    return this.#rpc(token, 'ff_set_hours', { p_pin: pin, p_date: date, p_hours: hours });
  }

  addPayment(token, pin, playerId, amount) {
    return this.#rpc(token, 'ff_add_payment', { p_pin: pin, p_player: playerId, p_amount: amount });
  }
}

export const store = CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY
  ? new SupabaseStore()
  : new LocalStore();
