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
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024, files: 4 },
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
    }));
  } catch { return []; }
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
