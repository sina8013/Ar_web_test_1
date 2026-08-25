import compression from 'compression';
import express from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { execFile as execFileCallback } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  cookieOptions, createFailureLimiter, createSignedToken, hashPassword, isLikelyBot, parseCookies, randomToken,
  passwordAccessVersion, readSignedToken, targetCookieName, verifyPassword, visitorHash,
} from './server/lib/security.js';
import {
  adminTarget, clamp, isValidAdminPath, isValidPath, normalizeAccess, normalizeAudio, normalizeChromaKey, normalizeDisplay, normalizePath,
  normalizeSettings, normalizeTarget, normalizeVideoMode, normalizeWaiting, publicSettings, publicTarget,
} from './server/lib/model.js';
import { adminCollection, collectionNeedsBuild, normalizeCollection, normalizeCollectionAudio, publicCollection } from './server/lib/collection-model.js';

const execFile = promisify(execFileCallback);
const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';
const storageRoot = path.resolve(process.env.STORAGE_DIR || path.join(projectRoot, 'storage'));
const mediaRoot = path.join(storageRoot, 'managed-targets');
const collectionMediaRoot = path.join(storageRoot, 'managed-collections');
const generalRoot = path.join(storageRoot, 'general');
const manifestPath = path.join(storageRoot, 'targets.json');
const collectionsPath = path.join(storageRoot, 'collections.json');
const settingsPath = path.join(storageRoot, 'settings.json');
const authPath = path.join(storageRoot, 'auth.json');
const analyticsPath = path.join(storageRoot, 'analytics.json');
const backupsRoot = path.join(projectRoot, 'backups');
const distRoot = path.join(projectRoot, 'dist');
const sslKeyPath = process.env.SSL_KEY_PATH;
const sslCertPath = process.env.SSL_CERT_PATH;

if (!existsSync(path.join(distRoot, 'index.html'))) {
  console.error('Production build not found. Run: npm run build');
  process.exit(1);
}

await Promise.all([mkdir(mediaRoot, { recursive: true }), mkdir(collectionMediaRoot, { recursive: true }), mkdir(generalRoot, { recursive: true }), mkdir(backupsRoot, { recursive: true })]);
if (!existsSync(manifestPath)) {
  const seedManifest = path.join(projectRoot, 'data', 'targets.json');
  if (existsSync(seedManifest)) {
    await copyFile(seedManifest, manifestPath);
    const seedMedia = path.join(projectRoot, 'public', 'managed-targets');
    if (existsSync(seedMedia)) await execFile('cp', ['-R', `${seedMedia}/.`, mediaRoot]);
  } else await writeFile(manifestPath, '[]\n');
}

const atomicJsonWrite = async (file, value) => {
  const temporary = `${file}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, file);
};
const readTargets = async () => JSON.parse(await readFile(manifestPath, 'utf8')).map(normalizeTarget);
const saveTargets = (targets) => atomicJsonWrite(manifestPath, targets.map(normalizeTarget));
const readCollections = async () => {
  try { return JSON.parse(await readFile(collectionsPath, 'utf8')).map(normalizeCollection); } catch { return []; }
};
const saveCollections = (collections) => atomicJsonWrite(collectionsPath, collections.map(normalizeCollection));
const readSettings = async () => {
  try { return normalizeSettings(JSON.parse(await readFile(settingsPath, 'utf8'))); } catch { return normalizeSettings(); }
};
const saveSettings = (settings) => atomicJsonWrite(settingsPath, normalizeSettings(settings));
const readAuth = async () => {
  try {
    const value = JSON.parse(await readFile(authPath, 'utf8'));
    return { passwordHash: typeof value.passwordHash === 'string' ? value.passwordHash : null, setupSkipped: Boolean(value.setupSkipped), sessionSecret: value.sessionSecret || randomToken(48) };
  } catch { return { passwordHash: null, setupSkipped: false, sessionSecret: randomToken(48) }; }
};
const saveAuth = (auth) => atomicJsonWrite(authPath, auth);
const readAnalytics = async () => {
  try { return JSON.parse(await readFile(analyticsPath, 'utf8')); } catch { return { targets: {} }; }
};
const extensionFor = (file, fallback) => {
  const extension = path.extname(file.originalname).toLowerCase();
  return /^\.[a-z0-9]{2,5}$/.test(extension) ? extension : fallback;
};
const parseTargetIds = (value) => {
  try { return [...new Set(JSON.parse(String(value || '[]')).filter((id) => typeof id === 'string'))].slice(0, 30); } catch { return []; }
};
const collectionAccessFromRequest = async (existing, body) => {
  const access = normalizeAccess(existing);
  const password = String(body.password || '');
  const userCanSetPassword = body.userCanSetPassword === 'true';
  if (password && password !== '******') {
    if (password.length < 6) throw Object.assign(new Error('رمز کالکشن باید حداقل 6 کاراکتر باشد.'), { statusCode: 400 });
    access.passwordHash = await hashPassword(password); access.passwordEnabled = true; access.userCanSetPassword = false;
  }
  if (userCanSetPassword && access.passwordHash) throw Object.assign(new Error('برای سپردن تعیین رمز به کاربر، ابتدا رمز فعلی را حذف کنید.'), { statusCode: 400 });
  if (body.passwordEnabled === 'true' && !userCanSetPassword && !access.passwordHash) throw Object.assign(new Error('برای فعال‌کردن رمز، رمز کالکشن را وارد کنید.'), { statusCode: 400 });
  access.userCanSetPassword = userCanSetPassword;
  access.passwordEnabled = userCanSetPassword ? false : body.passwordEnabled === 'true' && Boolean(access.passwordHash);
  return normalizeAccess(access);
};

// Persist generated tokens and normalized fields for existing cards once.
await saveTargets(await readTargets());
if (!existsSync(settingsPath)) await saveSettings(normalizeSettings());
if (!existsSync(collectionsPath)) await saveCollections([]);
const initialAuth = await readAuth();
if (!existsSync(authPath) || !initialAuth.sessionSecret) await saveAuth(initialAuth);

const upload = multer({
  storage: multer.memoryStorage(), limits: { fileSize: 120 * 1024 * 1024, files: 8 },
  fileFilter: (_request, file, callback) => {
    const safeImages = ['image/jpeg', 'image/png', 'image/webp'];
    const allowed = file.fieldname === 'mind' || safeImages.includes(file.mimetype) || file.mimetype.startsWith('video/') || file.mimetype.startsWith('audio/');
    callback(allowed ? null : new Error('نوع فایل پشتیبانی نمی‌شود.'), allowed);
  },
});
const backupUpload = multer({ dest: os.tmpdir(), limits: { fileSize: 500 * 1024 * 1024, files: 1 } });
const adminLoginFailures = createFailureLimiter({ limit: 5, lockMs: 30 * 60 * 1000 });
const cardUnlockFailures = createFailureLimiter({ limit: 5, lockMs: 15 * 60 * 1000 });
const clientAddress = (request) => request.socket.remoteAddress || request.ip || 'unknown';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'same-origin' },
  contentSecurityPolicy: { directives: { "img-src": ["'self'", 'data:', 'blob:'], "media-src": ["'self'", 'blob:'], "worker-src": ["'self'", 'blob:'], "connect-src": ["'self'"] } },
}));
app.use((_request, response, next) => {
  response.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet, noimageindex');
  next();
});
app.use(compression());
app.use(express.json({ limit: '64kb' }));

const sameOrigin = (request) => {
  const origin = request.get('origin');
  if (!origin) return true;
  try { return new URL(origin).host === request.get('host'); } catch { return false; }
};
const getAdminSession = async (request) => {
  const auth = await readAuth();
  if (!auth.passwordHash) return { auth, session: auth.setupSkipped ? { csrf: null, openMode: true } : null };
  const session = readSignedToken(parseCookies(request.headers.cookie).ar_admin, auth.sessionSecret);
  return { auth, session: session?.role === 'admin' ? session : null };
};
const setAdminSession = (response, auth) => {
  const csrf = randomToken(24);
  const maxAge = 12 * 60 * 60 * 1000;
  const token = createSignedToken({ role: 'admin', csrf, exp: Date.now() + maxAge }, auth.sessionSecret);
  response.append('Set-Cookie', `ar_admin=${encodeURIComponent(token)}; ${cookieOptions({ maxAge })}`);
  return csrf;
};
const requireAdmin = async (request, response, next) => {
  try {
    const { auth, session } = await getAdminSession(request);
    if (!session) return response.status(401).json({ error: 'برای ادامه وارد پنل مدیریت شوید.', code: 'AUTH_REQUIRED' });
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      if (!sameOrigin(request)) return response.status(403).json({ error: 'Origin درخواست معتبر نیست.' });
      if (auth.passwordHash && request.get('x-csrf-token') !== session.csrf) return response.status(403).json({ error: 'نشست منقضی یا درخواست نامعتبر است.', code: 'CSRF' });
    }
    request.adminSession = session;
    next();
  } catch (error) { next(error); }
};
const hasAdminMediaAccess = async (request) => Boolean((await getAdminSession(request)).session);
const hasTargetAccess = async (request, target, auth) => {
  if (target.access.userCanSetPassword && !target.access.passwordHash) return false;
  if (!target.access.passwordEnabled) return true;
  const value = parseCookies(request.headers.cookie)[targetCookieName(target.id)];
  const token = readSignedToken(value, auth.sessionSecret);
  return token?.targetId === target.id && token.passwordVersion === passwordAccessVersion(target.access.passwordHash);
};
const hasCollectionAccess = async (request, collection, auth) => {
  if (collection.access.userCanSetPassword && !collection.access.passwordHash) return false;
  if (!collection.access.passwordEnabled) return true;
  const value = parseCookies(request.headers.cookie)[targetCookieName(`collection:${collection.id}`)];
  const token = readSignedToken(value, auth.sessionSecret);
  return token?.collectionId === collection.id && token.passwordVersion === passwordAccessVersion(collection.access.passwordHash);
};

let analyticsQueue = Promise.resolve();
const recordView = (request, response, target, auth) => {
  if (isLikelyBot(request.get('user-agent'))) return;
  const cookies = parseCookies(request.headers.cookie);
  const visitorId = cookies.ar_visitor || randomToken(18);
  if (!cookies.ar_visitor) response.append('Set-Cookie', `ar_visitor=${encodeURIComponent(visitorId)}; ${cookieOptions({ maxAge: 365 * 24 * 60 * 60 * 1000 })}`);
  const identity = visitorHash(visitorId, target.id, auth.sessionSecret);
  analyticsQueue = analyticsQueue.then(async () => {
    const analytics = await readAnalytics();
    const current = analytics.targets[target.id] || { views: 0, visitors: {} };
    const now = Date.now();
    if (!current.visitors[identity] || now - current.visitors[identity] > 24 * 60 * 60 * 1000) {
      current.views += 1;
      current.visitors[identity] = now;
    }
    current.visitors = Object.fromEntries(Object.entries(current.visitors).filter(([, time]) => now - time < 31 * 24 * 60 * 60 * 1000).slice(-5000));
    analytics.targets[target.id] = current;
    await atomicJsonWrite(analyticsPath, analytics);
  }).catch((error) => console.error('Analytics write failed:', error));
};

app.get('/health', (_request, response) => response.json({ ok: true, uptime: process.uptime() }));
app.get('/robots.txt', (_request, response) => response.type('text/plain').send('User-agent: *\nDisallow: /\n'));
app.get('/manifest.webmanifest', async (_request, response, next) => {
  try {
    const settings = await readSettings();
    const light = settings.defaultTheme === 'light';
    response.setHeader('Cache-Control', 'no-cache');
    response.type('application/manifest+json').json({
      id: '/ar', name: settings.appName, short_name: settings.appName.slice(0, 24), description: 'تجربه واقعیت افزوده تصویری', lang: 'fa', dir: 'rtl',
      start_url: '/ar', scope: '/', display: 'standalone', display_override: ['fullscreen', 'standalone'], orientation: 'portrait-primary',
      background_color: light ? '#f2f4fb' : '#05060b', theme_color: light ? '#f2f4fb' : '#05060b', categories: ['entertainment', 'photo', 'utilities'],
      icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' }, { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }],
    });
  } catch (error) { next(error); }
});

// Authentication and first-run onboarding.
app.get('/api/admin/auth/status', async (request, response, next) => {
  try {
    const { auth, session } = await getAdminSession(request);
    response.json({ configured: Boolean(auth.passwordHash), authenticated: Boolean(session), setupSkipped: auth.setupSkipped, csrf: session?.csrf || null });
  } catch (error) { next(error); }
});
app.post('/api/admin/auth/setup', async (request, response, next) => {
  try {
    if (!sameOrigin(request)) return response.status(403).json({ error: 'Origin نامعتبر است.' });
    const auth = await readAuth();
    if (auth.passwordHash) return response.status(409).json({ error: 'رمز مدیریت قبلاً تنظیم شده است.' });
    const password = String(request.body.password || '');
    if (password !== String(request.body.passwordConfirm || '')) return response.status(400).json({ error: 'تکرار رمز مدیریت یکسان نیست.' });
    if (password.length < 10) return response.status(400).json({ error: 'رمز مدیریت باید حداقل 10 کاراکتر باشد.' });
    auth.passwordHash = await hashPassword(password); auth.setupSkipped = false; await saveAuth(auth);
    response.json({ ok: true, csrf: setAdminSession(response, auth) });
  } catch (error) { next(error); }
});
app.post('/api/admin/auth/skip', async (request, response, next) => {
  try {
    if (!sameOrigin(request)) return response.status(403).json({ error: 'Origin نامعتبر است.' });
    const auth = await readAuth();
    if (auth.passwordHash) return response.status(409).json({ error: 'پنل در حالت امن است.' });
    auth.setupSkipped = true; await saveAuth(auth);
    response.json({ ok: true, csrf: setAdminSession(response, auth) });
  } catch (error) { next(error); }
});
app.post('/api/admin/auth/login', async (request, response, next) => {
  try {
    if (!sameOrigin(request)) return response.status(403).json({ error: 'Origin نامعتبر است.' });
    const failureKey = `${clientAddress(request)}:admin`;
    const lock = adminLoginFailures.check(failureKey);
    if (lock.blocked) { response.setHeader('Retry-After', String(lock.retryAfterSeconds)); return response.status(429).json({ error: 'ورود پنل به‌دلیل 5 تلاش اشتباه برای 30 دقیقه قفل شده است.', retryAfterSeconds: lock.retryAfterSeconds }); }
    const auth = await readAuth();
    if (!auth.passwordHash || !await verifyPassword(request.body.password, auth.passwordHash)) {
      const failure = adminLoginFailures.fail(failureKey);
      if (failure.blocked) { response.setHeader('Retry-After', String(failure.retryAfterSeconds)); return response.status(429).json({ error: 'ورود پنل برای 30 دقیقه قفل شد.', retryAfterSeconds: failure.retryAfterSeconds }); }
      return response.status(401).json({ error: `رمز مدیریت صحیح نیست. ${failure.remaining} تلاش باقی مانده است.` });
    }
    adminLoginFailures.clear(failureKey);
    response.json({ ok: true, csrf: setAdminSession(response, auth) });
  } catch (error) { next(error); }
});
app.post('/api/admin/auth/logout', requireAdmin, async (_request, response) => {
  response.append('Set-Cookie', `ar_admin=; ${cookieOptions({ maxAge: 0 })}`);
  response.json({ ok: true });
});
app.post('/api/admin/auth/password', requireAdmin, async (request, response, next) => {
  try {
    const password = String(request.body.password || '');
    if (password !== String(request.body.passwordConfirm || '')) return response.status(400).json({ error: 'تکرار رمز مدیریت یکسان نیست.' });
    if (password.length < 10) return response.status(400).json({ error: 'رمز مدیریت باید حداقل 10 کاراکتر باشد.' });
    const auth = await readAuth(); auth.passwordHash = await hashPassword(password); auth.setupSkipped = false; await saveAuth(auth);
    response.json({ ok: true, csrf: setAdminSession(response, auth) });
  } catch (error) { next(error); }
});

// Public, read-only configuration and tokenized card access.
app.get('/api/public/config', async (_request, response, next) => {
  try { response.setHeader('Cache-Control', 'no-store'); response.json(publicSettings(await readSettings())); } catch (error) { next(error); }
});
app.get('/api/public/target', async (request, response, next) => {
  try {
    response.setHeader('Cache-Control', 'no-store');
    const settings = await readSettings();
    if (settings.maintenance.enabled) return response.status(503).json({ maintenance: true, settings: publicSettings(settings) });
    const name = normalizePath(request.query.name);
    const target = (await readTargets()).find((item) => item.path === name);
    if (!target) return response.status(404).json({ error: 'لینک کارت معتبر نیست.' });
    if (target.access.userCanSetPassword && !target.access.passwordHash) return response.status(428).json({ passwordSetupRequired: true, name: target.name });
    const auth = await readAuth();
    if (!await hasTargetAccess(request, target, auth)) return response.status(423).json({ locked: true, name: target.name, passwordEnabled: true });
    recordView(request, response, target, auth);
    response.json(publicTarget(target));
  } catch (error) { next(error); }
});
app.post('/api/public/target/unlock', async (request, response, next) => {
  try {
    const name = normalizePath(request.body.name);
    const failureKey = `${clientAddress(request)}:${name}`;
    const lock = cardUnlockFailures.check(failureKey);
    if (lock.blocked) { response.setHeader('Retry-After', String(lock.retryAfterSeconds)); return response.status(429).json({ error: 'این کارت به‌دلیل 5 رمز اشتباه برای 15 دقیقه قفل شده است.', retryAfterSeconds: lock.retryAfterSeconds }); }
    const target = (await readTargets()).find((item) => item.path === name);
    if (!target || !target.access.passwordEnabled) return response.status(404).json({ error: 'کارت پیدا نشد.' });
    if (!await verifyPassword(request.body.password, target.access.passwordHash)) {
      const failure = cardUnlockFailures.fail(failureKey);
      if (failure.blocked) { response.setHeader('Retry-After', String(failure.retryAfterSeconds)); return response.status(429).json({ error: 'کارت برای 15 دقیقه قفل شد.', retryAfterSeconds: failure.retryAfterSeconds }); }
      return response.status(401).json({ error: `رمز کارت صحیح نیست. ${failure.remaining} تلاش باقی مانده است.` });
    }
    cardUnlockFailures.clear(failureKey);
    const auth = await readAuth();
    const maxAge = 7 * 24 * 60 * 60 * 1000;
    const access = createSignedToken({ targetId: target.id, passwordVersion: passwordAccessVersion(target.access.passwordHash), exp: Date.now() + maxAge }, auth.sessionSecret);
    response.append('Set-Cookie', `${targetCookieName(target.id)}=${encodeURIComponent(access)}; ${cookieOptions({ maxAge })}`);
    response.json({ ok: true });
  } catch (error) { next(error); }
});

let passwordClaimQueue = Promise.resolve();
app.post('/api/public/target/claim-password', async (request, response, next) => {
  try {
    const name = normalizePath(request.body.name);
    const password = String(request.body.password || '');
    if (password.length < 6) return response.status(400).json({ error: 'رمز کارت باید حداقل 6 کاراکتر باشد.' });
    if (password !== String(request.body.passwordConfirm || '')) return response.status(400).json({ error: 'تکرار رمز کارت یکسان نیست.' });
    let claimedTarget;
    passwordClaimQueue = passwordClaimQueue.catch(() => undefined).then(async () => {
      const targets = await readTargets(); const target = targets.find((item) => item.path === name);
      if (!target) throw Object.assign(new Error('کارت پیدا نشد.'), { statusCode: 404 });
      if (!target.access.userCanSetPassword || target.access.passwordHash) throw Object.assign(new Error('رمز این کارت قبلاً تعیین شده است.'), { statusCode: 409 });
      claimedTarget = normalizeTarget({ ...target, access: { passwordEnabled: true, passwordHash: await hashPassword(password), userCanSetPassword: false } });
      await saveTargets(targets.map((item) => item.id === target.id ? claimedTarget : item));
    });
    await passwordClaimQueue;
    const auth = await readAuth(); const maxAge = 7 * 24 * 60 * 60 * 1000;
    const access = createSignedToken({ targetId: claimedTarget.id, passwordVersion: passwordAccessVersion(claimedTarget.access.passwordHash), exp: Date.now() + maxAge }, auth.sessionSecret);
    response.append('Set-Cookie', `${targetCookieName(claimedTarget.id)}=${encodeURIComponent(access)}; ${cookieOptions({ maxAge })}`);
    response.status(201).json({ ok: true });
  } catch (error) { if (error.statusCode) return response.status(error.statusCode).json({ error: error.message }); next(error); }
});

app.get('/api/public/collection', async (request, response, next) => {
  try {
    response.setHeader('Cache-Control', 'no-store');
    const settings = await readSettings();
    if (settings.maintenance.enabled) return response.status(503).json({ maintenance: true, settings: publicSettings(settings) });
    const name = normalizePath(request.query.collection);
    const collection = (await readCollections()).find((item) => item.path === name);
    if (!collection) return response.status(404).json({ error: 'لینک کالکشن معتبر نیست.' });
    if (collectionNeedsBuild(collection)) return response.status(409).json({ error: 'فایل Mind کالکشن هنوز ساخته نشده یا اعضای آن تغییر کرده‌اند.' });
    if (collection.access.userCanSetPassword && !collection.access.passwordHash) return response.status(428).json({ passwordSetupRequired: true, name: collection.name, resource: 'collection' });
    const auth = await readAuth();
    if (!await hasCollectionAccess(request, collection, auth)) return response.status(423).json({ locked: true, name: collection.name, passwordEnabled: true, resource: 'collection' });
    const targets = await readTargets();
    const payload = publicCollection(collection, targets);
    if (payload.targets.length !== collection.targetIds.length) return response.status(409).json({ error: 'یکی از تارگت‌های کالکشن حذف شده است؛ کالکشن را دوباره تنظیم و Build کنید.' });
    response.json(payload);
  } catch (error) { next(error); }
});

app.post('/api/public/collection/unlock', async (request, response, next) => {
  try {
    const name = normalizePath(request.body.collection);
    const failureKey = `${clientAddress(request)}:collection:${name}`;
    const lock = cardUnlockFailures.check(failureKey);
    if (lock.blocked) { response.setHeader('Retry-After', String(lock.retryAfterSeconds)); return response.status(429).json({ error: 'این کالکشن به‌دلیل 5 رمز اشتباه برای 15 دقیقه قفل شده است.', retryAfterSeconds: lock.retryAfterSeconds }); }
    const collection = (await readCollections()).find((item) => item.path === name);
    if (!collection?.access.passwordEnabled) return response.status(404).json({ error: 'کالکشن پیدا نشد.' });
    if (!await verifyPassword(request.body.password, collection.access.passwordHash)) {
      const failure = cardUnlockFailures.fail(failureKey);
      if (failure.blocked) { response.setHeader('Retry-After', String(failure.retryAfterSeconds)); return response.status(429).json({ error: 'کالکشن برای 15 دقیقه قفل شد.', retryAfterSeconds: failure.retryAfterSeconds }); }
      return response.status(401).json({ error: `رمز کالکشن صحیح نیست. ${failure.remaining} تلاش باقی مانده است.` });
    }
    cardUnlockFailures.clear(failureKey);
    const auth = await readAuth(); const maxAge = 7 * 24 * 60 * 60 * 1000;
    const access = createSignedToken({ collectionId: collection.id, passwordVersion: passwordAccessVersion(collection.access.passwordHash), exp: Date.now() + maxAge }, auth.sessionSecret);
    response.append('Set-Cookie', `${targetCookieName(`collection:${collection.id}`)}=${encodeURIComponent(access)}; ${cookieOptions({ maxAge })}`);
    response.json({ ok: true });
  } catch (error) { next(error); }
});

app.post('/api/public/collection/claim-password', async (request, response, next) => {
  try {
    const name = normalizePath(request.body.collection); const password = String(request.body.password || '');
    if (password.length < 6) return response.status(400).json({ error: 'رمز کالکشن باید حداقل 6 کاراکتر باشد.' });
    if (password !== String(request.body.passwordConfirm || '')) return response.status(400).json({ error: 'تکرار رمز کالکشن یکسان نیست.' });
    let claimedCollection;
    passwordClaimQueue = passwordClaimQueue.catch(() => undefined).then(async () => {
      const collections = await readCollections(); const collection = collections.find((item) => item.path === name);
      if (!collection) throw Object.assign(new Error('کالکشن پیدا نشد.'), { statusCode: 404 });
      if (!collection.access.userCanSetPassword || collection.access.passwordHash) throw Object.assign(new Error('رمز این کالکشن قبلاً تعیین شده است.'), { statusCode: 409 });
      claimedCollection = normalizeCollection({ ...collection, access: { passwordEnabled: true, passwordHash: await hashPassword(password), userCanSetPassword: false } });
      await saveCollections(collections.map((item) => item.id === collection.id ? claimedCollection : item));
    });
    await passwordClaimQueue;
    const auth = await readAuth(); const maxAge = 7 * 24 * 60 * 60 * 1000;
    const access = createSignedToken({ collectionId: claimedCollection.id, passwordVersion: passwordAccessVersion(claimedCollection.access.passwordHash), exp: Date.now() + maxAge }, auth.sessionSecret);
    response.append('Set-Cookie', `${targetCookieName(`collection:${claimedCollection.id}`)}=${encodeURIComponent(access)}; ${cookieOptions({ maxAge })}`);
    response.status(201).json({ ok: true });
  } catch (error) { if (error.statusCode) return response.status(error.statusCode).json({ error: error.message }); next(error); }
});

// Protect original media paths: an admin session or the card's current password cookie is required.
app.get('/managed-targets/:id/:filename', async (request, response, next) => {
  try {
    const targets = await readTargets();
    const target = targets.find((item) => item.id === request.params.id);
    const filename = path.basename(request.params.filename);
    if (!target || filename !== request.params.filename) return response.status(404).end();
    const auth = await readAuth();
    let publicAllowed = await hasTargetAccess(request, target, auth);
    if (!publicAllowed) {
      const collections = (await readCollections()).filter((collection) => collection.targetIds.includes(target.id));
      for (const collection of collections) {
        if (await hasCollectionAccess(request, collection, auth)) { publicAllowed = true; break; }
      }
    }
    if (!publicAllowed && !await hasAdminMediaAccess(request)) return response.status(403).end();
    response.setHeader('Cache-Control', 'private, max-age=3600');
    response.sendFile(path.join(mediaRoot, target.id, filename));
  } catch (error) { next(error); }
});
app.get('/managed-collections/:id/:filename', async (request, response, next) => {
  try {
    const collection = (await readCollections()).find((item) => item.id === request.params.id);
    const filename = path.basename(request.params.filename);
    if (!collection || filename !== request.params.filename) return response.status(404).end();
    const auth = await readAuth();
    if (!await hasCollectionAccess(request, collection, auth) && !await hasAdminMediaAccess(request)) return response.status(403).end();
    response.setHeader('Cache-Control', 'private, max-age=3600');
    response.sendFile(path.join(collectionMediaRoot, collection.id, filename));
  } catch (error) { next(error); }
});
app.use('/general-media', express.static(generalRoot, { maxAge: '1h', fallthrough: false }));

// Everything below this point is an authenticated manager API.
app.use(['/api/settings', '/api/targets', '/api/collections', '/api/admin/backup', '/api/admin/restore'], requireAdmin);
app.get('/api/settings', async (_request, response, next) => {
  try { response.json(await readSettings()); } catch (error) { next(error); }
});
app.post('/api/settings', upload.fields([{ name: 'generalWaitingAudio', maxCount: 1 }, { name: 'logo', maxCount: 1 }]), async (request, response, next) => {
  try {
    const settings = await readSettings();
    const generalAudio = request.files?.generalWaitingAudio?.[0]; const logo = request.files?.logo?.[0];
    if (generalAudio) {
      const filename = `waiting${extensionFor(generalAudio, '.mp3')}`; await writeFile(path.join(generalRoot, filename), generalAudio.buffer); settings.generalWaitingUrl = `/general-media/${filename}`;
    }
    if (logo) {
      const filename = `logo${extensionFor(logo, '.png')}`; await writeFile(path.join(generalRoot, filename), logo.buffer); settings.logoUrl = `/general-media/${filename}`;
    }
    if (request.body.removeAudio === 'true') settings.generalWaitingUrl = null;
    if (request.body.removeLogo === 'true') settings.logoUrl = null;
    settings.generalWaitingVolume = clamp(request.body.generalWaitingVolume, 0, 1, settings.generalWaitingVolume);
    settings.appName = request.body.appName ?? settings.appName; settings.defaultTheme = request.body.defaultTheme ?? settings.defaultTheme;
    if (!isValidAdminPath(request.body.adminPath)) return response.status(400).json({ error: 'آدرس پنل باید 3 تا 64 کاراکتر انگلیسی و شامل حروف، عدد، خط تیره یا زیرخط باشد.' });
    settings.adminPath = request.body.adminPath; settings.showManagerLink = request.body.showManagerLink === 'true';
    settings.announcement = { enabled: request.body.announcementEnabled === 'true', title: request.body.announcementTitle, message: request.body.announcementMessage };
    settings.maintenance = { enabled: request.body.maintenanceEnabled === 'true', title: request.body.maintenanceTitle, message: request.body.maintenanceMessage };
    await saveSettings(settings); response.json(await readSettings());
  } catch (error) { next(error); }
});
app.get('/api/targets', async (_request, response, next) => {
  try {
    const [targets, analytics] = await Promise.all([readTargets(), readAnalytics()]);
    response.json(targets.map((target) => adminTarget(target, analytics.targets?.[target.id]?.views || 0)));
  } catch (error) { next(error); }
});
app.get('/api/targets/active', async (_request, response, next) => {
  try { const target = (await readTargets()).find((item) => item.active); response.json(target ? adminTarget(target) : null); } catch (error) { next(error); }
});
app.get('/api/collections', async (_request, response, next) => {
  try { response.json((await readCollections()).map(adminCollection)); } catch (error) { next(error); }
});
app.post('/api/collections', upload.fields([{ name: 'cover', maxCount: 1 }, { name: 'customAudio', maxCount: 1 }]), async (request, response, next) => {
  try {
    const cover = request.files?.cover?.[0]; const customAudio = request.files?.customAudio?.[0];
    if (!cover) return response.status(400).json({ error: 'تصویر Waiting کالکشن لازم است.' });
    const collectionPath = normalizePath(request.body.path);
    if (!isValidPath(collectionPath)) return response.status(400).json({ error: 'Name کالکشن معتبر نیست.' });
    const collections = await readCollections();
    if (collections.some((item) => item.path === collectionPath)) return response.status(409).json({ error: 'این Name کالکشن قبلاً استفاده شده است.' });
    const targets = await readTargets(); const targetIds = parseTargetIds(request.body.targetIds);
    if (!targetIds.length || targetIds.some((id) => !targets.some((target) => target.id === id))) return response.status(400).json({ error: 'حداقل یک تارگت معتبر انتخاب کنید.' });
    const id = randomUUID(); const directory = path.join(collectionMediaRoot, id); await mkdir(directory, { recursive: true });
    const coverName = `cover${extensionFor(cover, '.jpg')}`; await writeFile(path.join(directory, coverName), cover.buffer);
    const audio = normalizeCollectionAudio({ source: request.body.audioSource, trigger: request.body.audioTrigger, multiPolicy: request.body.multiAudioPolicy, volume: request.body.audioVolume });
    if (customAudio) { const filename = `experience-audio${extensionFor(customAudio, '.mp3')}`; await writeFile(path.join(directory, filename), customAudio.buffer); audio.customUrl = `/managed-collections/${id}/${filename}`; }
    if (audio.source === 'custom' && !audio.customUrl) return response.status(400).json({ error: 'برای صدای ثابت، فایل صوتی آپلود کنید.' });
    const access = await collectionAccessFromRequest({}, request.body);
    const collection = normalizeCollection({ id, name: request.body.name, path: collectionPath, targetIds, maxTrack: request.body.maxTrack,
      coverUrl: `/managed-collections/${id}/${coverName}`, mindUrl: null, compiledTargetIds: [], audio, access, createdAt: new Date().toISOString() });
    await saveCollections([collection, ...collections]); response.status(201).json(adminCollection(collection));
  } catch (error) { if (error.statusCode) return response.status(error.statusCode).json({ error: error.message }); next(error); }
});
app.post('/api/collections/:id/settings', upload.fields([{ name: 'cover', maxCount: 1 }, { name: 'customAudio', maxCount: 1 }]), async (request, response, next) => {
  try {
    const collections = await readCollections(); const existing = collections.find((item) => item.id === request.params.id);
    if (!existing) return response.status(404).json({ error: 'کالکشن پیدا نشد.' });
    const collectionPath = normalizePath(request.body.path);
    if (!isValidPath(collectionPath)) return response.status(400).json({ error: 'Name کالکشن معتبر نیست.' });
    if (collections.some((item) => item.id !== existing.id && item.path === collectionPath)) return response.status(409).json({ error: 'این Name کالکشن قبلاً استفاده شده است.' });
    const targets = await readTargets(); const targetIds = parseTargetIds(request.body.targetIds);
    if (!targetIds.length || targetIds.some((id) => !targets.some((target) => target.id === id))) return response.status(400).json({ error: 'حداقل یک تارگت معتبر انتخاب کنید.' });
    const directory = path.join(collectionMediaRoot, existing.id); await mkdir(directory, { recursive: true });
    let coverUrl = existing.coverUrl; const cover = request.files?.cover?.[0]; if (cover) { const filename = `cover${extensionFor(cover, '.jpg')}`; await writeFile(path.join(directory, filename), cover.buffer); coverUrl = `/managed-collections/${existing.id}/${filename}`; }
    const audio = normalizeCollectionAudio({ ...existing.audio, source: request.body.audioSource, trigger: request.body.audioTrigger, multiPolicy: request.body.multiAudioPolicy, volume: request.body.audioVolume });
    const customAudio = request.files?.customAudio?.[0]; if (customAudio) { const filename = `experience-audio${extensionFor(customAudio, '.mp3')}`; await writeFile(path.join(directory, filename), customAudio.buffer); audio.customUrl = `/managed-collections/${existing.id}/${filename}`; }
    if (request.body.removeCustomAudio === 'true') audio.customUrl = null;
    if (audio.source === 'custom' && !audio.customUrl) return response.status(400).json({ error: 'برای صدای ثابت، فایل صوتی آپلود کنید.' });
    const access = await collectionAccessFromRequest(existing.access, request.body);
    const membershipChanged = targetIds.length !== existing.targetIds.length || targetIds.some((id, index) => existing.targetIds[index] !== id);
    const updated = normalizeCollection({ ...existing, name: request.body.name, path: collectionPath, targetIds, maxTrack: request.body.maxTrack, coverUrl, audio, access,
      mindUrl: membershipChanged ? null : existing.mindUrl, compiledTargetIds: membershipChanged ? [] : existing.compiledTargetIds });
    await saveCollections(collections.map((item) => item.id === existing.id ? updated : item)); response.json(adminCollection(updated));
  } catch (error) { if (error.statusCode) return response.status(error.statusCode).json({ error: error.message }); next(error); }
});
app.post('/api/collections/:id/build', upload.single('mind'), async (request, response, next) => {
  try {
    const collections = await readCollections(); const existing = collections.find((item) => item.id === request.params.id);
    if (!existing) return response.status(404).json({ error: 'کالکشن پیدا نشد.' });
    if (!request.file) return response.status(400).json({ error: 'فایل Mind لازم است.' });
    const compiledTargetIds = parseTargetIds(request.body.targetIds);
    if (compiledTargetIds.length !== existing.targetIds.length || compiledTargetIds.some((id, index) => id !== existing.targetIds[index])) return response.status(409).json({ error: 'اعضای کالکشن تغییر کرده‌اند؛ صفحه را تازه کنید و دوباره Build بزنید.' });
    const directory = path.join(collectionMediaRoot, existing.id); await mkdir(directory, { recursive: true }); await writeFile(path.join(directory, 'collection.mind'), request.file.buffer);
    const updated = normalizeCollection({ ...existing, mindUrl: `/managed-collections/${existing.id}/collection.mind`, compiledTargetIds });
    await saveCollections(collections.map((item) => item.id === existing.id ? updated : item)); response.json(adminCollection(updated));
  } catch (error) { next(error); }
});
app.delete('/api/collections/:id/password', async (request, response, next) => {
  try {
    const collections = await readCollections(); const existing = collections.find((item) => item.id === request.params.id);
    if (!existing) return response.status(404).json({ error: 'کالکشن پیدا نشد.' });
    const updated = normalizeCollection({ ...existing, access: { passwordEnabled: false, passwordHash: null, userCanSetPassword: false } });
    await saveCollections(collections.map((item) => item.id === existing.id ? updated : item)); response.json(adminCollection(updated));
  } catch (error) { next(error); }
});
app.delete('/api/collections/:id', async (request, response, next) => {
  try {
    const collections = await readCollections(); const existing = collections.find((item) => item.id === request.params.id);
    if (!existing) return response.status(404).json({ error: 'کالکشن پیدا نشد.' });
    await saveCollections(collections.filter((item) => item.id !== existing.id)); await rm(path.join(collectionMediaRoot, existing.id), { recursive: true, force: true }); response.json({ ok: true });
  } catch (error) { next(error); }
});
app.post('/api/targets', upload.fields([{ name: 'image', maxCount: 1 }, { name: 'video', maxCount: 1 }, { name: 'videoWebm', maxCount: 1 }, { name: 'videoMov', maxCount: 1 }, { name: 'mind', maxCount: 1 }]), async (request, response, next) => {
  try {
    const image = request.files?.image?.[0]; const video = request.files?.video?.[0]; const videoWebm = request.files?.videoWebm?.[0]; const videoMov = request.files?.videoMov?.[0]; const mind = request.files?.mind?.[0];
    const videoMode = normalizeVideoMode(request.body.videoMode);
    if (!image || !mind) return response.status(400).json({ error: 'فایل عکس و mind لازم است.' });
    if (videoMode !== 'alpha' && !video) return response.status(400).json({ error: 'فایل ویدئو لازم است.' });
    if (videoMode === 'alpha' && (!videoWebm || !videoMov)) return response.status(400).json({ error: 'برای ویدئوی شفاف، هر دو فایل WebM و MOV لازم است.' });
    if (videoMode === 'alpha' && path.extname(videoWebm.originalname).toLowerCase() !== '.webm') return response.status(400).json({ error: 'فایل Android باید WebM باشد.' });
    if (videoMode === 'alpha' && path.extname(videoMov.originalname).toLowerCase() !== '.mov') return response.status(400).json({ error: 'فایل iOS باید MOV باشد.' });
    const targetPath = normalizePath(request.body.path);
    if (!isValidPath(targetPath)) return response.status(400).json({ error: 'Name باید 2 تا 64 کاراکتر انگلیسی، عدد، خط تیره یا زیرخط باشد.' });
    const currentTargets = await readTargets();
    if (currentTargets.some((target) => target.path === targetPath)) return response.status(409).json({ error: 'این Name قبلاً استفاده شده است.' });
    const id = randomUUID(); const directory = path.join(mediaRoot, id); await mkdir(directory, { recursive: true });
    const imageName = `target${extensionFor(image, '.jpg')}`; const videoName = video ? `video${extensionFor(video, '.mp4')}` : null;
    const writes = [writeFile(path.join(directory, imageName), image.buffer), writeFile(path.join(directory, 'target.mind'), mind.buffer)];
    if (video) writes.push(writeFile(path.join(directory, videoName), video.buffer));
    if (videoWebm) writes.push(writeFile(path.join(directory, 'video-alpha.webm'), videoWebm.buffer));
    if (videoMov) writes.push(writeFile(path.join(directory, 'video-alpha.mov'), videoMov.buffer));
    await Promise.all(writes);
    const targets = currentTargets.map((target) => ({ ...target, active: false }));
    const target = normalizeTarget({ id, name: String(request.body.name || image.originalname).slice(0, 80), ratio: Number(request.body.ratio) || 1, path: targetPath,
      display: normalizeDisplay(), audio: normalizeAudio(), waiting: normalizeWaiting(), videoMode, chromaKey: normalizeChromaKey(request.body.chromaKey),
      imageUrl: `/managed-targets/${id}/${imageName}`, videoUrl: videoName ? `/managed-targets/${id}/${videoName}` : null,
      webmUrl: videoWebm ? `/managed-targets/${id}/video-alpha.webm` : null, movUrl: videoMov ? `/managed-targets/${id}/video-alpha.mov` : null,
      mindUrl: `/managed-targets/${id}/target.mind`, active: true, createdAt: new Date().toISOString(), access: normalizeAccess() });
    targets.unshift(target); await saveTargets(targets); response.status(201).json(adminTarget(target));
  } catch (error) { next(error); }
});
app.post('/api/targets/:id/settings', upload.fields([{ name: 'customAudio', maxCount: 1 }, { name: 'waitingAudio', maxCount: 1 }]), async (request, response, next) => {
  try {
    const targets = await readTargets(); const existing = targets.find((target) => target.id === request.params.id);
    if (!existing) return response.status(404).json({ error: 'تارگت پیدا نشد.' });
    const targetPath = normalizePath(request.body.path);
    if (!isValidPath(targetPath)) return response.status(400).json({ error: 'Name معتبر نیست.' });
    if (targets.some((target) => target.id !== existing.id && target.path === targetPath)) return response.status(409).json({ error: 'این Name قبلاً استفاده شده است.' });
    const directory = path.join(mediaRoot, existing.id); const audio = normalizeAudio({ ...existing.audio, source: request.body.audioSource, behavior: request.body.audioBehavior, volume: request.body.audioVolume });
    const waiting = normalizeWaiting({ ...existing.waiting, mode: request.body.waitingMode, volume: request.body.waitingVolume });
    const customAudio = request.files?.customAudio?.[0]; const waitingAudio = request.files?.waitingAudio?.[0];
    if (customAudio) { const filename = `custom-audio${extensionFor(customAudio, '.mp3')}`; await writeFile(path.join(directory, filename), customAudio.buffer); audio.customUrl = `/managed-targets/${existing.id}/${filename}`; }
    if (waitingAudio) { const filename = `waiting-audio${extensionFor(waitingAudio, '.mp3')}`; await writeFile(path.join(directory, filename), waitingAudio.buffer); waiting.customUrl = `/managed-targets/${existing.id}/${filename}`; }
    if (request.body.removeCustomAudio === 'true') audio.customUrl = null;
    if (request.body.removeWaitingAudio === 'true') waiting.customUrl = null;
    if (audio.source === 'custom' && !audio.customUrl) return response.status(400).json({ error: 'برای منبع صدای اختصاصی یک فایل صوتی آپلود کنید.' });
    if (waiting.mode === 'custom' && !waiting.customUrl) return response.status(400).json({ error: 'برای Waiting اختصاصی یک فایل صوتی آپلود کنید.' });
    let access = { ...existing.access };
    const userCanSetPassword = request.body.userCanSetPassword === 'true';
    const rawCardPassword = String(request.body.cardPassword || '');
    const cardPassword = rawCardPassword === '******' ? '' : rawCardPassword;
    if (cardPassword) {
      if (cardPassword.length < 6) return response.status(400).json({ error: 'رمز کارت باید حداقل 6 کاراکتر باشد.' });
      access.passwordHash = await hashPassword(cardPassword);
      access.userCanSetPassword = false;
    }
    if (userCanSetPassword && access.passwordHash) return response.status(400).json({ error: 'برای سپردن تعیین رمز به کاربر، ابتدا رمز فعلی را حذف کنید.' });
    access.userCanSetPassword = userCanSetPassword;
    access.passwordEnabled = userCanSetPassword ? false : request.body.passwordEnabled === 'true';
    if (access.passwordEnabled && !access.passwordHash) return response.status(400).json({ error: 'برای فعال‌سازی محافظت، رمز کارت را وارد کنید.' });
    const updatedTarget = normalizeTarget({ ...existing, name: String(request.body.name || existing.name).slice(0, 80), path: targetPath,
      display: normalizeDisplay({ opacity: request.body.opacity, scale: request.body.scale, feather: request.body.feather, fadeEnabled: request.body.fadeEnabled, fadeDuration: request.body.fadeDuration }),
      audio, waiting, access });
    const updated = targets.map((target) => target.id === existing.id ? updatedTarget : target); await saveTargets(updated); response.json(adminTarget(updatedTarget));
  } catch (error) { next(error); }
});
app.delete('/api/targets/:id/password', async (request, response, next) => {
  try {
    const targets = await readTargets(); const existing = targets.find((target) => target.id === request.params.id);
    if (!existing) return response.status(404).json({ error: 'تارگت پیدا نشد.' });
    const updatedTarget = normalizeTarget({ ...existing, access: { passwordEnabled: false, passwordHash: null, userCanSetPassword: false } });
    await saveTargets(targets.map((target) => target.id === existing.id ? updatedTarget : target));
    response.json(adminTarget(updatedTarget));
  } catch (error) { next(error); }
});
app.put('/api/targets/:id/activate', async (request, response, next) => {
  try { const targets = await readTargets(); if (!targets.some((target) => target.id === request.params.id)) return response.status(404).json({ error: 'تارگت پیدا نشد.' }); await saveTargets(targets.map((target) => ({ ...target, active: target.id === request.params.id }))); response.json({ ok: true }); } catch (error) { next(error); }
});
app.delete('/api/targets/:id', async (request, response, next) => {
  try {
    const targets = await readTargets(); const removed = targets.find((target) => target.id === request.params.id);
    if (!removed) return response.status(404).json({ error: 'تارگت پیدا نشد.' });
    const remaining = targets.filter((target) => target.id !== request.params.id); if (removed.active && remaining[0]) remaining[0].active = true;
    await saveTargets(remaining);
    const collections = await readCollections();
    await saveCollections(collections.map((collection) => collection.targetIds.includes(removed.id)
      ? normalizeCollection({ ...collection, targetIds: collection.targetIds.filter((id) => id !== removed.id), mindUrl: null, compiledTargetIds: [] })
      : collection));
    await rm(path.join(mediaRoot, request.params.id), { recursive: true, force: true }); response.json({ ok: true });
  } catch (error) { next(error); }
});

app.get('/api/admin/backup', async (_request, response, next) => {
  const archive = path.join(os.tmpdir(), `ar-backup-${randomUUID()}.tar.gz`);
  try {
    await execFile('tar', ['-czf', archive, '-C', storageRoot, '.']);
    response.download(archive, `ar-studio-backup-${new Date().toISOString().slice(0, 10)}.tar.gz`, async () => rm(archive, { force: true }));
  } catch (error) { await rm(archive, { force: true }); next(error); }
});
app.post('/api/admin/restore', backupUpload.single('backup'), async (request, response, next) => {
  const extractRoot = path.join(path.dirname(storageRoot), `.ar-restore-${randomUUID()}`);
  const oldRoot = `${storageRoot}.restore-old-${randomUUID()}`;
  try {
    if (!request.file) return response.status(400).json({ error: 'فایل Backup لازم است.' });
    const { stdout } = await execFile('tar', ['-tzf', request.file.path], { maxBuffer: 20 * 1024 * 1024 });
    const entries = stdout.split('\n').filter(Boolean);
    if (!entries.length || entries.some((entry) => entry.startsWith('/') || entry.split('/').includes('..'))) return response.status(400).json({ error: 'ساختار Backup امن یا معتبر نیست.' });
    const { stdout: verboseList } = await execFile('tar', ['-tvzf', request.file.path], { maxBuffer: 20 * 1024 * 1024 });
    if (verboseList.split('\n').filter(Boolean).some((line) => !['-', 'd'].includes(line[0]))) return response.status(400).json({ error: 'Backup دارای لینک یا فایل ویژه غیرمجاز است.' });
    await mkdir(extractRoot, { recursive: true }); await execFile('tar', ['-xzf', request.file.path, '-C', extractRoot, '--no-same-owner', '--no-same-permissions']);
    const restoredManifest = path.join(extractRoot, 'targets.json');
    if (!existsSync(restoredManifest) || !Array.isArray(JSON.parse(await readFile(restoredManifest, 'utf8')))) return response.status(400).json({ error: 'targets.json معتبر در Backup پیدا نشد.' });
    await mkdir(backupsRoot, { recursive: true }); await execFile('tar', ['-czf', path.join(backupsRoot, `before-restore-${Date.now()}.tar.gz`), '-C', storageRoot, '.']);
    await rename(storageRoot, oldRoot); await rename(extractRoot, storageRoot); await rm(oldRoot, { recursive: true, force: true });
    await Promise.all([mkdir(mediaRoot, { recursive: true }), mkdir(collectionMediaRoot, { recursive: true }), mkdir(generalRoot, { recursive: true })]);
    response.json({ ok: true, relogin: true });
  } catch (error) {
    if (existsSync(oldRoot) && !existsSync(storageRoot)) await rename(oldRoot, storageRoot).catch(() => undefined);
    next(error);
  } finally {
    if (request.file?.path) await rm(request.file.path, { force: true });
    if (existsSync(extractRoot)) await rm(extractRoot, { recursive: true, force: true });
  }
});

// Legacy URLs remain usable but are immediately upgraded to the new tokenized query format.
app.get('/ar/:legacy', async (request, response, next) => {
  try {
    const target = (await readTargets()).find((item) => item.path === normalizePath(request.params.legacy));
    if (!target) return response.redirect(302, '/ar');
    response.redirect(302, `/ar?name=${encodeURIComponent(target.path)}`);
  } catch (error) { next(error); }
});
app.get('/sw.js', (_request, response) => {
  response.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  response.setHeader('Service-Worker-Allowed', '/');
  response.type('application/javascript').sendFile(path.join(distRoot, 'sw.js'));
});
app.get('/:candidate', async (request, response, next) => {
  try {
    const settings = await readSettings();
    if (request.params.candidate !== settings.adminPath) return next();
    if (isLikelyBot(request.get('user-agent'))) return response.status(404).end();
    response.setHeader('Cache-Control', 'no-store, private');
    response.sendFile(path.join(distRoot, 'manager.html'));
  } catch (error) { next(error); }
});
app.get(['/manager.html'], (_request, response) => response.status(404).end());
app.use(express.static(distRoot, { maxAge: '1d', index: false }));
app.get(['/', '/ar'], (_request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.sendFile(path.join(distRoot, 'index.html'));
});
app.get('/{*splat}', (_request, response) => response.status(404).sendFile(path.join(distRoot, 'index.html')));
app.use((error, _request, response, _next) => {
  console.error(error);
  response.status(error instanceof multer.MulterError ? 400 : 500).json({ error: error.message || 'خطای داخلی سرور' });
});

const useHttps = Boolean(sslKeyPath && sslCertPath);
if (useHttps && (!existsSync(sslKeyPath) || !existsSync(sslCertPath))) { console.error('SSL_KEY_PATH or SSL_CERT_PATH does not exist.'); process.exit(1); }
const server = useHttps
  ? https.createServer({ key: await readFile(sslKeyPath), cert: await readFile(sslCertPath) }, app).listen(port, host)
  : app.listen(port, host);
server.on('listening', () => console.log(`AR server listening on ${useHttps ? 'https' : 'http'}://${host}:${port}`));
const shutdown = (signal) => { console.log(`${signal} received; shutting down...`); server.close(() => process.exit(0)); setTimeout(() => process.exit(1), 10_000).unref(); };
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
