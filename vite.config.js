import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const dataDirectory = path.join(root, 'data');
const mediaDirectory = path.join(root, 'public', 'managed-targets');
const manifestPath = path.join(dataDirectory, 'targets.json');
const settingsPath = path.join(dataDirectory, 'settings.json');
const generalMediaDirectory = path.join(root, 'public', 'general-media');
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024, files: 6 },
});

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
const readTargets = async () => {
  try {
    return JSON.parse(await readFile(manifestPath, 'utf8')).map((target) => ({
      ...target,
      path: typeof target.path === 'string' ? target.path : '',
      display: normalizeDisplay(target.display),
      videoMode: normalizeVideoMode(target.videoMode),
      chromaKey: normalizeChromaKey(target.chromaKey),
      audio: normalizeAudio(target.audio),
      waiting: normalizeWaiting(target.waiting),
    }));
  } catch { return []; }
};
const readSettings = async () => {
  try { return normalizeGeneralSettings(JSON.parse(await readFile(settingsPath, 'utf8'))); }
  catch { return normalizeGeneralSettings(); }
};
const saveSettings = async (settings) => {
  await mkdir(dataDirectory, { recursive: true });
  await writeFile(settingsPath, JSON.stringify(normalizeGeneralSettings(settings), null, 2));
};
const saveTargets = async (targets) => {
  await mkdir(dataDirectory, { recursive: true });
  await writeFile(manifestPath, JSON.stringify(targets, null, 2));
};
const sendJson = (response, status, body) => {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(body));
};
const extensionFor = (file, fallback) => {
  const extension = path.extname(file.originalname).toLowerCase();
  return /^\.[a-z0-9]{2,5}$/.test(extension) ? extension : fallback;
};
const readJsonBody = (request) => new Promise((resolve, reject) => {
  let body = '';
  request.on('data', (chunk) => { body += chunk; if (body.length > 32768) reject(new Error('درخواست بیش از حد بزرگ است.')); });
  request.on('end', () => { try { resolve(JSON.parse(body || '{}')); } catch (error) { reject(error); } });
  request.on('error', reject);
});

const targetManagerApi = () => ({
  name: 'target-manager-api',
  configureServer(server) { attachApi(server.middlewares); },
  configurePreviewServer(server) { attachApi(server.middlewares); },
});

const attachApi = (app) => {
  app.use('/api/settings', async (request, response) => {
    try {
      if (request.method === 'GET') return sendJson(response, 200, await readSettings());
      if (request.method === 'POST') return upload.single('generalWaitingAudio')(request, response, async (error) => {
        if (error) return sendJson(response, 400, { error: error.message });
        try {
          const settings = await readSettings();
          if (request.file) {
            await mkdir(generalMediaDirectory, { recursive: true });
            const filename = `waiting${extensionFor(request.file, '.mp3')}`;
            await writeFile(path.join(generalMediaDirectory, filename), request.file.buffer);
            settings.generalWaitingUrl = `/general-media/${filename}`;
          }
          if (request.body.removeAudio === 'true') settings.generalWaitingUrl = null;
          settings.generalWaitingVolume = clamp(request.body.generalWaitingVolume, 0, 1, settings.generalWaitingVolume);
          await saveSettings(settings); return sendJson(response, 200, settings);
        } catch (uploadError) { return sendJson(response, 500, { error: uploadError.message }); }
      });
      return sendJson(response, 405, { error: 'متد پشتیبانی نمی‌شود.' });
    } catch (error) { return sendJson(response, 500, { error: error.message }); }
  });
  app.use('/api/targets', async (request, response, next) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      const segments = url.pathname.split('/').filter(Boolean);
      const id = segments[0];

      if (request.method === 'GET' && url.pathname === '/') {
        return sendJson(response, 200, await readTargets());
      }
      if (request.method === 'GET' && url.pathname === '/active') {
        const targets = await readTargets();
        return sendJson(response, 200, targets.find((target) => target.active) || null);
      }
      if (request.method === 'GET' && segments[0] === 'path' && segments[1]) {
        const targetPath = normalizePath(decodeURIComponent(segments[1]));
        const target = (await readTargets()).find((item) => item.path === targetPath);
        return target
          ? sendJson(response, 200, target)
          : sendJson(response, 404, { error: 'تارگتی برای این Path پیدا نشد.' });
      }
      if (request.method === 'POST' && url.pathname === '/') {
        return upload.fields([{ name: 'image', maxCount: 1 }, { name: 'video', maxCount: 1 }, { name: 'videoWebm', maxCount: 1 }, { name: 'videoMov', maxCount: 1 }, { name: 'mind', maxCount: 1 }])(request, response, async (error) => {
          if (error) return sendJson(response, 400, { error: error.message });
          try {
            const image = request.files?.image?.[0];
            const video = request.files?.video?.[0];
            const videoWebm = request.files?.videoWebm?.[0];
            const videoMov = request.files?.videoMov?.[0];
            const mind = request.files?.mind?.[0];
            const videoMode = normalizeVideoMode(request.body.videoMode);
            if (!image || !mind) return sendJson(response, 400, { error: 'فایل عکس و mind لازم است.' });
            if (videoMode !== 'alpha' && !video) return sendJson(response, 400, { error: 'فایل ویدئو لازم است.' });
            if (videoMode === 'alpha' && (!videoWebm || !videoMov)) return sendJson(response, 400, { error: 'برای ویدئوی شفاف، هر دو فایل WebM و MOV لازم است.' });
            if (videoMode === 'alpha' && path.extname(videoWebm.originalname).toLowerCase() !== '.webm') return sendJson(response, 400, { error: 'فایل Android باید WebM باشد.' });
            if (videoMode === 'alpha' && path.extname(videoMov.originalname).toLowerCase() !== '.mov') return sendJson(response, 400, { error: 'فایل iOS باید MOV باشد.' });
            const targetPath = normalizePath(request.body.path);
            if (!isValidPath(targetPath)) return sendJson(response, 400, { error: 'Path باید ۲ تا ۶۴ کاراکتر انگلیسی، عدد، خط تیره یا زیرخط باشد.' });
            const currentTargets = await readTargets();
            if (currentTargets.some((target) => target.path === targetPath)) return sendJson(response, 409, { error: 'این Path قبلاً استفاده شده است.' });

            const targetId = randomUUID();
            const directory = path.join(mediaDirectory, targetId);
            await mkdir(directory, { recursive: true });
            const imageName = `target${extensionFor(image, '.jpg')}`;
            const videoName = video ? `video${extensionFor(video, '.mp4')}` : null;
            const writes = [writeFile(path.join(directory, imageName), image.buffer), writeFile(path.join(directory, 'target.mind'), mind.buffer)];
            if (video) writes.push(writeFile(path.join(directory, videoName), video.buffer));
            if (videoWebm) writes.push(writeFile(path.join(directory, 'video-alpha.webm'), videoWebm.buffer));
            if (videoMov) writes.push(writeFile(path.join(directory, 'video-alpha.mov'), videoMov.buffer));
            await Promise.all(writes);
            const targets = currentTargets.map((target) => ({ ...target, active: false }));
            const target = {
              id: targetId,
              name: String(request.body.name || image.originalname).slice(0, 80),
              ratio: Number(request.body.ratio) || 1,
              path: targetPath,
              display: normalizeDisplay(),
              audio: normalizeAudio(),
              waiting: normalizeWaiting(),
              videoMode,
              chromaKey: normalizeChromaKey(request.body.chromaKey),
              imageUrl: `/managed-targets/${targetId}/${imageName}`,
              videoUrl: videoName ? `/managed-targets/${targetId}/${videoName}` : null,
              webmUrl: videoWebm ? `/managed-targets/${targetId}/video-alpha.webm` : null,
              movUrl: videoMov ? `/managed-targets/${targetId}/video-alpha.mov` : null,
              mindUrl: `/managed-targets/${targetId}/target.mind`,
              active: true,
              createdAt: new Date().toISOString(),
            };
            targets.unshift(target);
            await saveTargets(targets);
            return sendJson(response, 201, target);
          } catch (uploadError) { return sendJson(response, 500, { error: uploadError.message }); }
        });
      }
      if (request.method === 'PATCH' && id && segments[1] === 'path') {
        const body = await readJsonBody(request);
        const targetPath = normalizePath(body.path);
        if (targetPath && !isValidPath(targetPath)) return sendJson(response, 400, { error: 'Path باید ۲ تا ۶۴ کاراکتر انگلیسی، عدد، خط تیره یا زیرخط باشد.' });
        const targets = await readTargets();
        if (!targets.some((target) => target.id === id)) return sendJson(response, 404, { error: 'تارگت پیدا نشد.' });
        if (targetPath && targets.some((target) => target.id !== id && target.path === targetPath)) return sendJson(response, 409, { error: 'این Path قبلاً استفاده شده است.' });
        const updated = targets.map((target) => target.id === id ? { ...target, path: targetPath } : target);
        await saveTargets(updated);
        return sendJson(response, 200, updated.find((target) => target.id === id));
      }
      if (request.method === 'PATCH' && id && segments[1] === 'display') {
        const body = await readJsonBody(request);
        const targets = await readTargets();
        if (!targets.some((target) => target.id === id)) return sendJson(response, 404, { error: 'تارگت پیدا نشد.' });
        const display = normalizeDisplay(body);
        const updated = targets.map((target) => target.id === id ? { ...target, display } : target);
        await saveTargets(updated);
        return sendJson(response, 200, updated.find((target) => target.id === id));
      }
      if (request.method === 'POST' && id && segments[1] === 'settings') {
        return upload.fields([{ name: 'customAudio', maxCount: 1 }, { name: 'waitingAudio', maxCount: 1 }])(request, response, async (error) => {
          if (error) return sendJson(response, 400, { error: error.message });
          try {
            const targets = await readTargets();
            const existing = targets.find((target) => target.id === id);
            if (!existing) return sendJson(response, 404, { error: 'تارگت پیدا نشد.' });
            const targetPath = normalizePath(request.body.path);
            if (targetPath && !isValidPath(targetPath)) return sendJson(response, 400, { error: 'Path معتبر نیست.' });
            if (targetPath && targets.some((target) => target.id !== id && target.path === targetPath)) return sendJson(response, 409, { error: 'این Path قبلاً استفاده شده است.' });
            const directory = path.join(mediaDirectory, id);
            const audio = normalizeAudio({ ...existing.audio, source: request.body.audioSource, behavior: request.body.audioBehavior, volume: request.body.audioVolume });
            const waiting = normalizeWaiting({ ...existing.waiting, mode: request.body.waitingMode, volume: request.body.waitingVolume });
            const customAudio = request.files?.customAudio?.[0];
            const waitingAudio = request.files?.waitingAudio?.[0];
            if (customAudio) {
              const filename = `custom-audio${extensionFor(customAudio, '.mp3')}`;
              await writeFile(path.join(directory, filename), customAudio.buffer);
              audio.customUrl = `/managed-targets/${id}/${filename}`;
            }
            if (waitingAudio) {
              const filename = `waiting-audio${extensionFor(waitingAudio, '.mp3')}`;
              await writeFile(path.join(directory, filename), waitingAudio.buffer);
              waiting.customUrl = `/managed-targets/${id}/${filename}`;
            }
            if (request.body.removeCustomAudio === 'true') audio.customUrl = null;
            if (request.body.removeWaitingAudio === 'true') waiting.customUrl = null;
            if (audio.source === 'custom' && !audio.customUrl) return sendJson(response, 400, { error: 'برای منبع صدای اختصاصی یک فایل صوتی آپلود کن.' });
            if (waiting.mode === 'custom' && !waiting.customUrl) return sendJson(response, 400, { error: 'برای Waiting اختصاصی یک فایل صوتی آپلود کن.' });
            const display = normalizeDisplay({ opacity: request.body.opacity, scale: request.body.scale, feather: request.body.feather, fadeEnabled: request.body.fadeEnabled, fadeDuration: request.body.fadeDuration });
            const updated = targets.map((target) => target.id === id ? { ...target, path: targetPath, display, audio, waiting } : target);
            await saveTargets(updated);
            return sendJson(response, 200, updated.find((target) => target.id === id));
          } catch (uploadError) { return sendJson(response, 500, { error: uploadError.message }); }
        });
      }
      if (request.method === 'PUT' && id && segments[1] === 'activate') {
        const targets = await readTargets();
        if (!targets.some((target) => target.id === id)) return sendJson(response, 404, { error: 'تارگت پیدا نشد.' });
        await saveTargets(targets.map((target) => ({ ...target, active: target.id === id })));
        return sendJson(response, 200, { ok: true });
      }
      if (request.method === 'DELETE' && id) {
        const targets = await readTargets();
        const removed = targets.find((target) => target.id === id);
        if (!removed) return sendJson(response, 404, { error: 'تارگت پیدا نشد.' });
        const remaining = targets.filter((target) => target.id !== id);
        if (removed.active && remaining[0]) remaining[0].active = true;
        await saveTargets(remaining);
        await rm(path.join(mediaDirectory, id), { recursive: true, force: true });
        return sendJson(response, 200, { ok: true });
      }
      next();
    } catch (error) { sendJson(response, 500, { error: error.message }); }
  });
};

export default defineConfig(({ mode }) => ({
  plugins: [targetManagerApi(), ...(mode === 'https' ? [basicSsl()] : [])],
  server: { host: '0.0.0.0', port: 5173 },
  preview: { host: '0.0.0.0', port: 4173 },
  build: {
    target: 'es2020',
    rollupOptions: { input: { app: path.join(root, 'index.html'), manager: path.join(root, 'manager.html') } },
  },
  test: { include: ['tests/*.test.js'] },
}));
