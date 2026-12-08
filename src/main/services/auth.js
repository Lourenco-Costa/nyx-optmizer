'use strict';

/**
 * Autenticacao local do Nyx.
 *
 * As contas sao guardadas como hashes scrypt; a palavra-passe nunca fica
 * em texto no projeto. A sessao vive apenas enquanto a app esta aberta,
 * por isso o ecra de login aparece em cada arranque.
 */

const crypto = require('crypto');
const accountFile = require('./auth-accounts.json');

const ACCOUNTS = Array.isArray(accountFile.accounts) ? accountFile.accounts : [];
const MAX_ATTEMPTS = 6;
const ATTEMPT_WINDOW_MS = 60_000;
const DUMMY_SALT = 'nyx-login-dummy-salt-2026';
const DUMMY_HASH = crypto.scryptSync('nyx-invalid-password', DUMMY_SALT, 64);

let session = null;
const attempts = new Map();

function normalize(value) {
  return String(value || '').trim().toLowerCase();
}

function matches(entry, identifier) {
  if (!entry) return false;
  return [entry.login, entry.email].filter(Boolean).some((value) => normalize(value) === identifier);
}

function verify(password, entry) {
  const salt = entry ? entry.salt : DUMMY_SALT;
  const expected = entry ? Buffer.from(entry.hash, 'hex') : DUMMY_HASH;
  const actual = crypto.scryptSync(String(password || ''), salt, 64);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function rateKey(identifier) {
  return identifier || '__empty__';
}

function isLimited(identifier) {
  const now = Date.now();
  const key = rateKey(identifier);
  const record = attempts.get(key);
  if (!record || now - record.startedAt > ATTEMPT_WINDOW_MS) {
    attempts.delete(key);
    return false;
  }
  return record.count >= MAX_ATTEMPTS;
}

function noteFailure(identifier) {
  const now = Date.now();
  const key = rateKey(identifier);
  const record = attempts.get(key);
  if (!record || now - record.startedAt > ATTEMPT_WINDOW_MS) {
    attempts.set(key, { startedAt: now, count: 1 });
    return;
  }
  record.count += 1;
}

function clearFailures(identifier) {
  attempts.delete(rateKey(identifier));
}

function publicSession(value) {
  if (!value) return null;
  return {
    id: value.id,
    name: value.name,
    login: value.login,
    role: value.role,
    tier: value.tier,
    planLabel: value.planLabel,
    guest: Boolean(value.guest),
    initials: value.initials,
    startedAt: value.startedAt,
  };
}

function createSession(entry) {
  const role = entry.role === 'owner' ? 'owner' : entry.role === 'staff' ? 'staff' : 'pro';
  const name = String(entry.name || entry.login || 'Nyx');
  session = {
    id: entry.id,
    name,
    login: entry.login,
    role,
    tier: role,
    planLabel: role === 'owner' ? 'Owner' : role === 'staff' ? 'Staff' : 'Pro',
    guest: false,
    initials: name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase(),
    startedAt: new Date().toISOString(),
  };
  return publicSession(session);
}

function login(identifier, password) {
  const key = normalize(identifier);
  if (!key || !String(password || '')) {
    return { ok: false, message: 'Preenche o utilizador e a palavra-passe.' };
  }
  if (key.length > 120 || String(password).length > 200) {
    return { ok: false, message: 'Os dados introduzidos sao demasiado longos.' };
  }
  if (isLimited(key)) {
    return { ok: false, message: 'Demasiadas tentativas. Espera um minuto e tenta novamente.' };
  }

  const entry = ACCOUNTS.find((account) => matches(account, key));
  const valid = verify(password, entry);
  if (!entry || !valid) {
    noteFailure(key);
    return { ok: false, message: 'Conta ou palavra-passe incorreta.' };
  }

  clearFailures(key);
  return { ok: true, user: createSession(entry) };
}

function enterFree() {
  session = {
    id: 'free-guest',
    name: 'Convidado',
    login: 'free',
    role: 'free',
    tier: 'free',
    planLabel: 'Free',
    guest: true,
    initials: 'FR',
    startedAt: new Date().toISOString(),
  };
  return { ok: true, user: publicSession(session) };
}

function status() {
  return publicSession(session);
}

function logout() {
  session = null;
  return { ok: true };
}

module.exports = {
  login,
  enterFree,
  status,
  logout,
};
