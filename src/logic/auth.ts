// ─────────────────────────────────────────────────────────────
// LOGIN WITH A PIN
//
//   • Each person taps their name, then types a 4–6 digit PIN.
//   • PINs are never stored as-is: only a salted scrypt hash.
//   • 5 wrong PINs in a row lock that person out for 1 minute.
//   • A login creates a session (random token in an HttpOnly cookie).
//   • Roles: "admin" can open the ERP, "cashier" only the POS.
//   • First run: if no admin has a PIN yet, the app asks to create one.
// ─────────────────────────────────────────────────────────────
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { type Db, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';

export type Role = 'admin' | 'cashier';

export interface User {
  id: number;
  name: string;
  role: Role;
  active: number;
  /** true if a PIN is set (the hash itself never leaves this file) */
  has_pin: number;
  /** 1 = offered on the POS under Cash out → Salary (until chosen: cashiers yes, admins no) */
  gets_salary: number;
}

const SESSION_HOURS = 12;
const MAX_FAILS = 5;
const LOCK_MS = 60_000;

// ══ PIN hashing ═════════════════════════════════════════════

/** "salt:hash" — scrypt is slow on purpose, so a stolen database can't be brute-forced quickly. */
export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pin, salt, 32, { N: 2 ** 14, r: 8, p: 1 });
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

function verifyPin(pin: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(pin, Buffer.from(saltHex, 'hex'), expected.length, { N: 2 ** 14, r: 8, p: 1 });
  return timingSafeEqual(actual, expected);
}

export function checkPinFormat(pin: string): void {
  if (!/^\d{4,6}$/.test(pin)) throw new UserError('PIN must be 4 to 6 digits.');
}

// ══ Users ═══════════════════════════════════════════════════

/** SQL: is this user offered under Cash out → Salary? */
export const GETS_SALARY = "coalesce(gets_salary, role <> 'admin')";

const USER_COLUMNS = `id, name, role, active, (pin_hash IS NOT NULL) AS has_pin, ${GETS_SALARY} AS gets_salary`;

export function getUser(db: Db, id: number): User {
  const user = one<User>(db, `SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, id);
  if (!user) throw new UserError('User not found.');
  return user;
}

export function listUsers(db: Db): User[] {
  return all<User>(db, `SELECT ${USER_COLUMNS} FROM users ORDER BY active DESC, role, name`);
}

/** People shown on the login screen: active and with a PIN. */
export function loginUsers(db: Db): User[] {
  return all<User>(db, `SELECT ${USER_COLUMNS} FROM users WHERE active = 1 AND pin_hash IS NOT NULL ORDER BY name`);
}

/** True when nobody can open the ERP yet — the first-run setup is needed. */
export function needsSetup(db: Db): boolean {
  return !one(db, "SELECT 1 FROM users WHERE role = 'admin' AND active = 1 AND pin_hash IS NOT NULL");
}

export interface UserInput {
  name: string;
  role: string;
  /** empty = keep the current PIN */
  pin: string;
  active: boolean;
  /** Offered under Cash out → Salary; left out = by role */
  getsSalary?: boolean;
}

/** Creates (id = null) or updates a person. Returns the user id. */
export function saveUser(db: Db, id: number | null, input: UserInput): number {
  const name = input.name.trim();
  if (!name) throw new UserError('Enter a name.');
  if (input.role !== 'admin' && input.role !== 'cashier') throw new UserError('Choose a role.');
  if (one(db, 'SELECT 1 FROM users WHERE name = ? AND id IS NOT ?', name, id)) throw new UserError(`${name} already exists.`);
  if (input.pin) checkPinFormat(input.pin);

  if (id === null) {
    if (!input.pin) throw new UserError('Set a PIN for the new person.');
    return run(db, 'INSERT INTO users (name, role, pin_hash, active) VALUES (?, ?, ?, ?)',
      name, input.role, hashPin(input.pin), input.active ? 1 : 0).id;
  }

  const current = getUser(db, id);
  const losesAdmin = current.role === 'admin' && current.active && (input.role !== 'admin' || !input.active);
  if (losesAdmin) {
    const otherAdmins = one<{ n: number }>(db,
      "SELECT count(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND pin_hash IS NOT NULL AND id != ?", id)!.n;
    if (otherAdmins === 0) throw new UserError('Keep at least one active admin, or nobody can open the ERP.');
  }
  run(db, 'UPDATE users SET name = ?, role = ?, active = ? WHERE id = ?', name, input.role, input.active ? 1 : 0, id);
  if (input.getsSalary !== undefined) run(db, 'UPDATE users SET gets_salary = ? WHERE id = ?', input.getsSalary ? 1 : 0, id);
  if (input.pin) run(db, 'UPDATE users SET pin_hash = ? WHERE id = ?', hashPin(input.pin), id);
  if (!input.active) run(db, 'DELETE FROM sessions WHERE user_id = ?', id); // log them out everywhere
  return id;
}

/** First run: give the first admin a name and PIN. */
export function setupFirstAdmin(db: Db, name: string, pin: string): number {
  if (!needsSetup(db)) throw new UserError('Setup is already done.');
  checkPinFormat(pin);
  const admin = one<{ id: number }>(db, "SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
  if (admin) {
    run(db, 'UPDATE users SET name = ?, pin_hash = ?, active = 1 WHERE id = ?', name.trim() || 'Admin', hashPin(pin), admin.id);
    return admin.id;
  }
  return run(db, "INSERT INTO users (name, role, pin_hash) VALUES (?, 'admin', ?)", name.trim() || 'Admin', hashPin(pin)).id;
}

// ══ Login and sessions ══════════════════════════════════════

/** Wrong-PIN counter per person, kept in memory (resets when the app restarts). */
const failures = new Map<number, { count: number; lockedUntil: number }>();

/** Checks the PIN and returns a new session token. */
export function login(db: Db, userId: number, pin: string, now = Date.now()): string {
  const record = one<{ pin_hash: string | null; active: number }>(db, 'SELECT pin_hash, active FROM users WHERE id = ?', userId);
  if (!record || !record.active || !record.pin_hash) throw new UserError('This person can’t log in.');

  const f = failures.get(userId);
  if (f && f.lockedUntil > now) {
    const seconds = Math.ceil((f.lockedUntil - now) / 1000);
    throw new UserError(`Too many wrong PINs. Try again in ${seconds} seconds.`);
  }

  if (!verifyPin(pin, record.pin_hash)) {
    const count = (f?.count ?? 0) + 1;
    failures.set(userId, { count: count >= MAX_FAILS ? 0 : count, lockedUntil: count >= MAX_FAILS ? now + LOCK_MS : 0 });
    throw new UserError(count >= MAX_FAILS ? 'Too many wrong PINs. Locked for 1 minute.' : 'Wrong PIN. Try again.');
  }

  failures.delete(userId);
  const token = randomBytes(24).toString('hex');
  run(db, 'INSERT INTO sessions (id, user_id) VALUES (?, ?)', token, userId);
  return token;
}

/** The person behind a session token, or null if it is missing, expired or the person is inactive. */
export function userForSession(db: Db, token: string | undefined): User | null {
  if (!token) return null;
  const user = one<User & { last_seen: string }>(db, `
    SELECT u.id, u.name, u.role, u.active, (u.pin_hash IS NOT NULL) AS has_pin, s.last_seen
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.id = ? AND u.active = 1 AND s.last_seen > datetime('now', 'localtime', ?)`,
    token, `-${SESSION_HOURS} hours`);
  if (!user) return null;
  run(db, "UPDATE sessions SET last_seen = datetime('now', 'localtime') WHERE id = ?", token);
  const { last_seen: _ignored, ...rest } = user;
  return rest;
}

export function logout(db: Db, token: string | undefined): void {
  if (token) run(db, 'DELETE FROM sessions WHERE id = ?', token);
}
