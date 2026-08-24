import { createHash, createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);

export const randomToken = (bytes = 24) => randomBytes(bytes).toString('base64url');

export const hashPassword = async (password) => {
  const salt = randomToken(16);
  const derived = await scrypt(String(password), salt, 64);
  return `scrypt$${salt}$${Buffer.from(derived).toString('base64url')}`;
};

export const verifyPassword = async (password, stored) => {
  const [algorithm, salt, encoded] = String(stored || '').split('$');
  if (algorithm !== 'scrypt' || !salt || !encoded) return false;
  const expected = Buffer.from(encoded, 'base64url');
  const actual = Buffer.from(await scrypt(String(password), salt, expected.length));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};

export const parseCookies = (header = '') => Object.fromEntries(String(header).split(';').map((part) => {
  const index = part.indexOf('=');
  if (index < 0) return null;
  return [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
}).filter(Boolean));

const sign = (payload, secret) => createHmac('sha256', secret).update(payload).digest('base64url');

export const createSignedToken = (data, secret) => {
  const payload = Buffer.from(JSON.stringify(data)).toString('base64url');
  return `${payload}.${sign(payload, secret)}`;
};

export const readSignedToken = (token, secret) => {
  try {
    const [payload, signature] = String(token || '').split('.');
    if (!payload || !signature) return null;
    const expected = sign(payload, secret);
    const providedBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (providedBuffer.length !== expectedBuffer.length || !timingSafeEqual(providedBuffer, expectedBuffer)) return null;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (data.exp && Date.now() > data.exp) return null;
    return data;
  } catch { return null; }
};

export const safeTokenEqual = (provided, expected) => {
  const left = Buffer.from(String(provided || ''));
  const right = Buffer.from(String(expected || ''));
  return left.length === right.length && timingSafeEqual(left, right);
};

export const targetCookieName = (id) => `ar_access_${createHash('sha256').update(String(id)).digest('hex').slice(0, 16)}`;

export const passwordAccessVersion = (passwordHash) => createHash('sha256').update(String(passwordHash || '')).digest('base64url').slice(0, 18);

export const isLikelyBot = (userAgent = '') => /bot|crawler|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegrambot|discordbot|headless|lighthouse|pagespeed|uptimerobot|monitoring/i.test(userAgent);

export const visitorHash = (visitorId, targetId, secret) => createHash('sha256').update(`${visitorId}:${targetId}:${secret}`).digest('hex');

export const createRateLimiter = ({ limit, windowMs }) => {
  const attempts = new Map();
  return (key) => {
    const now = Date.now();
    const recent = (attempts.get(key) || []).filter((time) => now - time < windowMs);
    recent.push(now);
    attempts.set(key, recent);
    if (attempts.size > 5000) {
      for (const [entry, values] of attempts) if (!values.some((time) => now - time < windowMs)) attempts.delete(entry);
    }
    return recent.length <= limit;
  };
};

export const createFailureLimiter = ({ limit, lockMs }) => {
  const entries = new Map();
  const cleanup = () => {
    const now = Date.now();
    if (entries.size <= 5000) return;
    for (const [key, value] of entries) if (!value.blockedUntil || value.blockedUntil <= now) entries.delete(key);
  };
  return {
    check(key) {
      const value = entries.get(key);
      if (!value?.blockedUntil || value.blockedUntil <= Date.now()) {
        if (value?.blockedUntil) entries.delete(key);
        return { blocked: false, retryAfterSeconds: 0 };
      }
      return { blocked: true, retryAfterSeconds: Math.ceil((value.blockedUntil - Date.now()) / 1000) };
    },
    fail(key) {
      const previous = entries.get(key) || { failures: 0, blockedUntil: 0 };
      const failures = previous.failures + 1;
      const blockedUntil = failures >= limit ? Date.now() + lockMs : 0;
      entries.set(key, { failures: blockedUntil ? 0 : failures, blockedUntil });
      cleanup();
      return { blocked: Boolean(blockedUntil), failures, remaining: Math.max(0, limit - failures), retryAfterSeconds: blockedUntil ? Math.ceil(lockMs / 1000) : 0 };
    },
    clear(key) { entries.delete(key); },
  };
};

export const cookieOptions = ({ maxAge, httpOnly = true } = {}) => [
  'Path=/',
  httpOnly ? 'HttpOnly' : '',
  'Secure',
  'SameSite=Strict',
  Number.isFinite(maxAge) ? `Max-Age=${Math.floor(maxAge / 1000)}` : '',
].filter(Boolean).join('; ');
