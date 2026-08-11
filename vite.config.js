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
  limits: { fileSize: 100 * 1024 * 1024, files: 3 },
});

const readTargets = async () => {
  try { return JSON.parse(await readFile(manifestPath, 'utf8')); } catch { return []; }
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
      if (request.method === 'POST' && url.pathname === '/') {
        return upload.fields([{ name: 'image', maxCount: 1 }, { name: 'video', maxCount: 1 }, { name: 'mind', maxCount: 1 }])(request, response, async (error) => {
          if (error) return sendJson(response, 400, { error: error.message });
          try {
            const image = request.files?.image?.[0];
            const video = request.files?.video?.[0];
            const mind = request.files?.mind?.[0];
            if (!image || !video || !mind) return sendJson(response, 400, { error: 'هر سه فایل عکس، ویدئو و mind لازم است.' });

            const targetId = randomUUID();
            const directory = path.join(mediaDirectory, targetId);
            await mkdir(directory, { recursive: true });
            const imageName = `target${extensionFor(image, '.jpg')}`;
            const videoName = `video${extensionFor(video, '.mp4')}`;
            await Promise.all([
              writeFile(path.join(directory, imageName), image.buffer),
              writeFile(path.join(directory, videoName), video.buffer),
              writeFile(path.join(directory, 'target.mind'), mind.buffer),
            ]);
            const targets = (await readTargets()).map((target) => ({ ...target, active: false }));
            const target = {
              id: targetId,
              name: String(request.body.name || image.originalname).slice(0, 80),
              ratio: Number(request.body.ratio) || 1,
              imageUrl: `/managed-targets/${targetId}/${imageName}`,
              videoUrl: `/managed-targets/${targetId}/${videoName}`,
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
