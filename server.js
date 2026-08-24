import compression from 'compression';
import express from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';
const storageRoot = path.resolve(process.env.STORAGE_DIR || path.join(projectRoot, 'storage'));
const mediaRoot = path.join(storageRoot, 'managed-targets');
const manifestPath = path.join(storageRoot, 'targets.json');
const settingsPath = path.join(storageRoot, 'settings.json');
const distRoot = path.join(projectRoot, 'dist');
const sslKeyPath = process.env.SSL_KEY_PATH;
const sslCertPath = process.env.SSL_CERT_PATH;

if (!existsSync(path.join(distRoot, 'index.html'))) {
  console.error('Production build not found. Run: npm run build');
  process.exit(1);
}
await mkdir(mediaRoot, { recursive: true });
if (!existsSync(manifestPath)) {
  const seedManifest = path.join(projectRoot, 'data', 'targets.json');
  if (existsSync(seedManifest)) {
    await copyFile(seedManifest, manifestPath);
    const seedMedia = path.join(projectRoot, 'public', 'managed-targets', 'initial-target');
    const targetMedia = path.join(mediaRoot, 'initial-target');
    if (existsSync(seedMedia) && !existsSync(targetMedia)) {
      await mkdir(targetMedia, { recursive: true });
      await Promise.all(['target.jpg', 'target.mind', 'video.mp4'].map((file) => copyFile(path.join(seedMedia, file), path.join(targetMedia, file))));
    }
  } else await writeFile(manifestPath, '[]\n');
}

const normalizePath = (value) => String(value || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
const isValidPath = (value) => /^[a-z0-9][a-z0-9_-]{1,63}$/.test(value);
const clamp = (value, minimum, maximum, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(maximum, Math.max(minimum, number)) : fallback;
};
const normalizeDisplay = (display = {}) => ({
  opacity: clamp(display.opacity, 0.1, 1, 1),
  scale: clamp(display.scale, 0.8, 1.35, 1.045),
  feather: clamp(display.feather, 0, 0.2, 0.055),
  fadeEnabled: display.fadeEnabled === true || display.fadeEnabled === 'true',
  fadeDuration: clamp(display.fadeDuration, 0.1, 5, 0.8),
});
const normalizeAudio = (audio = {}) => ({
  source: ['none', 'video', 'custom'].includes(audio.source) ? audio.source : 'video',
  behavior: ['continuous', 'restart'].includes(audio.behavior) ? audio.behavior : 'restart',
  volume: clamp(audio.volume, 0, 1, 1),
  customUrl: typeof audio.customUrl === 'string' ? audio.customUrl : null,
});
const normalizeWaiting = (waiting = {}) => ({
  mode: ['none', 'general', 'custom'].includes(waiting.mode) ? waiting.mode : 'none',
  volume: clamp(waiting.volume, 0, 1, 0.7),
  customUrl: typeof waiting.customUrl === 'string' ? waiting.customUrl : null,
});
const normalizeGeneralSettings = (settings = {}) => ({
  generalWaitingUrl: typeof settings.generalWaitingUrl === 'string' ? settings.generalWaitingUrl : null,
  generalWaitingVolume: clamp(settings.generalWaitingVolume, 0, 1, 0.7),
});
const normalizeVideoMode = (value) => ['simple', 'chroma', 'alpha'].includes(value) ? value : 'simple';
const normalizeChromaKey = (value) => /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : '#00ff00';
const readTargets = async () => JSON.parse(await readFile(manifestPath, 'utf8')).map((target) => ({
  ...target,
  path: typeof target.path === 'string' ? target.path : '',
  display: normalizeDisplay(target.display),
  videoMode: normalizeVideoMode(target.videoMode),
  chromaKey: normalizeChromaKey(target.chromaKey),
  audio: normalizeAudio(target.audio),
  waiting: normalizeWaiting(target.waiting),
}));
const saveTargets = async (targets) => {
  const temporary = `${manifestPath}.tmp`;
  await writeFile(temporary, JSON.stringify(targets, null, 2));
  await rename(temporary, manifestPath);
};
const readSettings = async () => {
  try { return normalizeGeneralSettings(JSON.parse(await readFile(settingsPath, 'utf8'))); }
  catch { return normalizeGeneralSettings(); }
};
const saveSettings = async (settings) => {
  const temporary = `${settingsPath}.tmp`;
  await writeFile(temporary, JSON.stringify(normalizeGeneralSettings(settings), null, 2));
  await rename(temporary, settingsPath);
};
const extensionFor = (file, fallback) => {
  const extension = path.extname(file.originalname).toLowerCase();
  return /^\.[a-z0-9]{2,5}$/.test(extension) ? extension : fallback;
};
const upload = multer({
  storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024, files: 6 },
  fileFilter: (_request, file, callback) => {
    const allowed = file.fieldname === 'mind' || file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/') || file.mimetype.startsWith('audio/');
    callback(allowed ? null : new Error('نوع فایل پشتیبانی نمی‌شود.'), allowed);
  },
});

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'same-origin' },
  contentSecurityPolicy: {
    directives: {
      "img-src": ["'self'", 'data:', 'blob:'],
      "media-src": ["'self'", 'blob:'],
      "worker-src": ["'self'", 'blob:'],
    },
  },
}));
app.use(compression());
app.use(express.json({ limit: '32kb' }));
app.get('/health', (_request, response) => response.json({ ok: true, uptime: process.uptime() }));
app.get('/api/settings', async (_request, response, next) => {
  try { response.json(await readSettings()); } catch (error) { next(error); }
});
app.post('/api/settings', upload.single('generalWaitingAudio'), async (request, response, next) => {
  try {
    const settings = await readSettings();
    if (request.file) {
      const directory = path.join(storageRoot, 'general');
      await mkdir(directory, { recursive: true });
      const filename = `waiting${extensionFor(request.file, '.mp3')}`;
      await writeFile(path.join(directory, filename), request.file.buffer);
      settings.generalWaitingUrl = `/general-media/${filename}`;
    }
    if (request.body.removeAudio === 'true') settings.generalWaitingUrl = null;
    settings.generalWaitingVolume = clamp(request.body.generalWaitingVolume, 0, 1, settings.generalWaitingVolume);
    await saveSettings(settings);
    response.json(settings);
  } catch (error) { next(error); }
});
app.get('/api/targets', async (_request, response, next) => {
  try { response.json(await readTargets()); } catch (error) { next(error); }
});
app.get('/api/targets/active', async (_request, response, next) => {
  try { response.json((await readTargets()).find((target) => target.active) || null); } catch (error) { next(error); }
});
app.get('/api/targets/path/:path', async (request, response, next) => {
  try {
    const targetPath = normalizePath(request.params.path);
    const target = (await readTargets()).find((item) => item.path === targetPath);
    if (!target) return response.status(404).json({ error: 'تارگتی برای این Path پیدا نشد.' });
    response.json(target);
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
    if (!isValidPath(targetPath)) return response.status(400).json({ error: 'Path باید ۲ تا ۶۴ کاراکتر انگلیسی، عدد، خط تیره یا زیرخط باشد.' });
    const currentTargets = await readTargets();
    if (currentTargets.some((target) => target.path === targetPath)) return response.status(409).json({ error: 'این Path قبلاً استفاده شده است.' });
    const id = randomUUID(); const directory = path.join(mediaRoot, id);
    const imageName = `target${extensionFor(image, '.jpg')}`; const videoName = video ? `video${extensionFor(video, '.mp4')}` : null;
    await mkdir(directory, { recursive: true });
    const writes = [writeFile(path.join(directory, imageName), image.buffer), writeFile(path.join(directory, 'target.mind'), mind.buffer)];
    if (video) writes.push(writeFile(path.join(directory, videoName), video.buffer));
    if (videoWebm) writes.push(writeFile(path.join(directory, 'video-alpha.webm'), videoWebm.buffer));
    if (videoMov) writes.push(writeFile(path.join(directory, 'video-alpha.mov'), videoMov.buffer));
    await Promise.all(writes);
    const targets = currentTargets.map((target) => ({ ...target, active: false }));
    const target = { id, name: String(request.body.name || image.originalname).slice(0, 80), ratio: Number(request.body.ratio) || 1,
      path: targetPath, display: normalizeDisplay(), audio: normalizeAudio(), waiting: normalizeWaiting(), videoMode, chromaKey: normalizeChromaKey(request.body.chromaKey), imageUrl: `/managed-targets/${id}/${imageName}`,
      videoUrl: videoName ? `/managed-targets/${id}/${videoName}` : null, webmUrl: videoWebm ? `/managed-targets/${id}/video-alpha.webm` : null,
      movUrl: videoMov ? `/managed-targets/${id}/video-alpha.mov` : null, mindUrl: `/managed-targets/${id}/target.mind`, active: true, createdAt: new Date().toISOString() };
    targets.unshift(target); await saveTargets(targets); response.status(201).json(target);
  } catch (error) { next(error); }
});
app.patch('/api/targets/:id/path', async (request, response, next) => {
  try {
    const targetPath = normalizePath(request.body.path);
    if (targetPath && !isValidPath(targetPath)) return response.status(400).json({ error: 'Path باید ۲ تا ۶۴ کاراکتر انگلیسی، عدد، خط تیره یا زیرخط باشد.' });
    const targets = await readTargets();
    if (!targets.some((target) => target.id === request.params.id)) return response.status(404).json({ error: 'تارگت پیدا نشد.' });
    if (targetPath && targets.some((target) => target.id !== request.params.id && target.path === targetPath)) return response.status(409).json({ error: 'این Path قبلاً استفاده شده است.' });
    const updated = targets.map((target) => target.id === request.params.id ? { ...target, path: targetPath } : target);
    await saveTargets(updated);
    response.json(updated.find((target) => target.id === request.params.id));
  } catch (error) { next(error); }
});
app.patch('/api/targets/:id/display', async (request, response, next) => {
  try {
    const targets = await readTargets();
    if (!targets.some((target) => target.id === request.params.id)) return response.status(404).json({ error: 'تارگت پیدا نشد.' });
    const display = normalizeDisplay(request.body);
    const updated = targets.map((target) => target.id === request.params.id ? { ...target, display } : target);
    await saveTargets(updated);
    response.json(updated.find((target) => target.id === request.params.id));
  } catch (error) { next(error); }
});
app.post('/api/targets/:id/settings', upload.fields([{ name: 'customAudio', maxCount: 1 }, { name: 'waitingAudio', maxCount: 1 }]), async (request, response, next) => {
  try {
    const targets = await readTargets();
    const existing = targets.find((target) => target.id === request.params.id);
    if (!existing) return response.status(404).json({ error: 'تارگت پیدا نشد.' });
    const targetPath = normalizePath(request.body.path);
    if (targetPath && !isValidPath(targetPath)) return response.status(400).json({ error: 'Path معتبر نیست.' });
    if (targetPath && targets.some((target) => target.id !== existing.id && target.path === targetPath)) return response.status(409).json({ error: 'این Path قبلاً استفاده شده است.' });
    const directory = path.join(mediaRoot, existing.id);
    const audio = normalizeAudio({ ...existing.audio, source: request.body.audioSource, behavior: request.body.audioBehavior, volume: request.body.audioVolume });
    const waiting = normalizeWaiting({ ...existing.waiting, mode: request.body.waitingMode, volume: request.body.waitingVolume });
    const customAudio = request.files?.customAudio?.[0];
    const waitingAudio = request.files?.waitingAudio?.[0];
    if (customAudio) {
      const filename = `custom-audio${extensionFor(customAudio, '.mp3')}`;
      await writeFile(path.join(directory, filename), customAudio.buffer);
      audio.customUrl = `/managed-targets/${existing.id}/${filename}`;
    }
    if (waitingAudio) {
      const filename = `waiting-audio${extensionFor(waitingAudio, '.mp3')}`;
      await writeFile(path.join(directory, filename), waitingAudio.buffer);
      waiting.customUrl = `/managed-targets/${existing.id}/${filename}`;
    }
    if (request.body.removeCustomAudio === 'true') audio.customUrl = null;
    if (request.body.removeWaitingAudio === 'true') waiting.customUrl = null;
    if (audio.source === 'custom' && !audio.customUrl) return response.status(400).json({ error: 'برای منبع صدای اختصاصی یک فایل صوتی آپلود کن.' });
    if (waiting.mode === 'custom' && !waiting.customUrl) return response.status(400).json({ error: 'برای Waiting اختصاصی یک فایل صوتی آپلود کن.' });
    const display = normalizeDisplay({
      opacity: request.body.opacity, scale: request.body.scale, feather: request.body.feather,
      fadeEnabled: request.body.fadeEnabled, fadeDuration: request.body.fadeDuration,
    });
    const updated = targets.map((target) => target.id === existing.id ? { ...target, path: targetPath, display, audio, waiting } : target);
    await saveTargets(updated);
    response.json(updated.find((target) => target.id === existing.id));
  } catch (error) { next(error); }
});
app.put('/api/targets/:id/activate', async (request, response, next) => {
  try {
    const targets = await readTargets();
    if (!targets.some((target) => target.id === request.params.id)) return response.status(404).json({ error: 'تارگت پیدا نشد.' });
    await saveTargets(targets.map((target) => ({ ...target, active: target.id === request.params.id })));
    response.json({ ok: true });
  } catch (error) { next(error); }
});
app.delete('/api/targets/:id', async (request, response, next) => {
  try {
    const targets = await readTargets(); const removed = targets.find((target) => target.id === request.params.id);
    if (!removed) return response.status(404).json({ error: 'تارگت پیدا نشد.' });
    const remaining = targets.filter((target) => target.id !== request.params.id);
    if (removed.active && remaining[0]) remaining[0].active = true;
    await saveTargets(remaining); await rm(path.join(mediaRoot, request.params.id), { recursive: true, force: true });
    response.json({ ok: true });
  } catch (error) { next(error); }
});

app.use('/managed-targets', express.static(mediaRoot, { maxAge: '1h', fallthrough: false }));
app.use('/general-media', express.static(path.join(storageRoot, 'general'), { maxAge: '1h', fallthrough: false }));
app.use(express.static(distRoot, { maxAge: '1d', index: false }));
app.get(['/manager', '/manager.html'], (_request, response) => response.sendFile(path.join(distRoot, 'manager.html')));
app.get('/{*splat}', (_request, response) => response.sendFile(path.join(distRoot, 'index.html')));
app.use((error, _request, response, _next) => {
  console.error(error);
  response.status(error instanceof multer.MulterError ? 400 : 500).json({ error: error.message || 'خطای داخلی سرور' });
});

const useHttps = Boolean(sslKeyPath && sslCertPath);
if (useHttps && (!existsSync(sslKeyPath) || !existsSync(sslCertPath))) {
  console.error('SSL_KEY_PATH or SSL_CERT_PATH does not exist.');
  process.exit(1);
}
const server = useHttps
  ? https.createServer({ key: await readFile(sslKeyPath), cert: await readFile(sslCertPath) }, app).listen(port, host)
  : app.listen(port, host);
server.on('listening', () => console.log(`AR server listening on ${useHttps ? 'https' : 'http'}://${host}:${port}`));
const shutdown = (signal) => {
  console.log(`${signal} received; shutting down...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
