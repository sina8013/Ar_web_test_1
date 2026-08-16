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
});
const readTargets = async () => JSON.parse(await readFile(manifestPath, 'utf8')).map((target) => ({
  ...target,
  path: typeof target.path === 'string' ? target.path : '',
  display: normalizeDisplay(target.display),
}));
const saveTargets = async (targets) => {
  const temporary = `${manifestPath}.tmp`;
  await writeFile(temporary, JSON.stringify(targets, null, 2));
  await rename(temporary, manifestPath);
};
const extensionFor = (file, fallback) => {
  const extension = path.extname(file.originalname).toLowerCase();
  return /^\.[a-z0-9]{2,5}$/.test(extension) ? extension : fallback;
};
const upload = multer({
  storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024, files: 3 },
  fileFilter: (_request, file, callback) => {
    const allowed = file.fieldname === 'mind' || file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/');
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
app.post('/api/targets', upload.fields([{ name: 'image', maxCount: 1 }, { name: 'video', maxCount: 1 }, { name: 'mind', maxCount: 1 }]), async (request, response, next) => {
  try {
    const image = request.files?.image?.[0]; const video = request.files?.video?.[0]; const mind = request.files?.mind?.[0];
    if (!image || !video || !mind) return response.status(400).json({ error: 'هر سه فایل عکس، ویدئو و mind لازم است.' });
    const targetPath = normalizePath(request.body.path);
    if (!isValidPath(targetPath)) return response.status(400).json({ error: 'Path باید ۲ تا ۶۴ کاراکتر انگلیسی، عدد، خط تیره یا زیرخط باشد.' });
    const currentTargets = await readTargets();
    if (currentTargets.some((target) => target.path === targetPath)) return response.status(409).json({ error: 'این Path قبلاً استفاده شده است.' });
    const id = randomUUID(); const directory = path.join(mediaRoot, id);
    const imageName = `target${extensionFor(image, '.jpg')}`; const videoName = `video${extensionFor(video, '.mp4')}`;
    await mkdir(directory, { recursive: true });
    await Promise.all([writeFile(path.join(directory, imageName), image.buffer), writeFile(path.join(directory, videoName), video.buffer), writeFile(path.join(directory, 'target.mind'), mind.buffer)]);
    const targets = currentTargets.map((target) => ({ ...target, active: false }));
    const target = { id, name: String(request.body.name || image.originalname).slice(0, 80), ratio: Number(request.body.ratio) || 1,
      path: targetPath, display: normalizeDisplay(), imageUrl: `/managed-targets/${id}/${imageName}`, videoUrl: `/managed-targets/${id}/${videoName}`, mindUrl: `/managed-targets/${id}/target.mind`, active: true, createdAt: new Date().toISOString() };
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
