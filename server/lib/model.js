export const normalizePath = (value) => String(value || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
export const isValidPath = (value) => /^[a-z0-9][a-z0-9_-]{1,63}$/.test(value);
export const normalizeAdminPath = (value) => String(value || 'manager').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
const reservedAdminPaths = new Set(['ar', 'api', 'assets', 'icons', 'managed-targets', 'general-media', 'health', 'manager.html', 'robots.txt', 'sw.js', 'manifest.webmanifest']);
export const isValidAdminPath = (value) => /^[a-z0-9][a-z0-9_-]{2,63}$/.test(normalizeAdminPath(value)) && !reservedAdminPaths.has(normalizeAdminPath(value));
export const clamp = (value, minimum, maximum, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(maximum, Math.max(minimum, number)) : fallback;
};
export const normalizeDisplay = (display = {}) => ({
  opacity: clamp(display.opacity, 0.1, 1, 1), scale: clamp(display.scale, 0.8, 1.35, 1.045), feather: clamp(display.feather, 0, 0.2, 0.055),
  fadeEnabled: display.fadeEnabled === true || display.fadeEnabled === 'true', fadeDuration: clamp(display.fadeDuration, 0.1, 5, 0.8),
});
export const normalizeAudio = (audio = {}) => ({
  source: ['none', 'video', 'custom'].includes(audio.source) ? audio.source : 'video', behavior: ['continuous', 'restart'].includes(audio.behavior) ? audio.behavior : 'restart',
  volume: clamp(audio.volume, 0, 1, 1), customUrl: typeof audio.customUrl === 'string' ? audio.customUrl : null,
});
export const normalizeWaiting = (waiting = {}) => ({
  mode: ['none', 'general', 'custom'].includes(waiting.mode) ? waiting.mode : 'none', volume: clamp(waiting.volume, 0, 1, 0.7),
  customUrl: typeof waiting.customUrl === 'string' ? waiting.customUrl : null,
});
export const normalizeVideoMode = (value) => ['simple', 'chroma', 'alpha'].includes(value) ? value : 'simple';
export const normalizeChromaKey = (value) => /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : '#00ff00';
export const normalizeAccess = (access = {}) => {
  const passwordHash = typeof access.passwordHash === 'string' ? access.passwordHash : null;
  return { passwordEnabled: Boolean(access.passwordEnabled && passwordHash), passwordHash, userCanSetPassword: Boolean(access.userCanSetPassword && !passwordHash) };
};
export const normalizeTarget = (target = {}) => {
  const { shareToken: _legacyShareToken, ...rest } = target;
  return {
  ...rest, path: typeof target.path === 'string' ? normalizePath(target.path) : '', display: normalizeDisplay(target.display), videoMode: normalizeVideoMode(target.videoMode),
  chromaKey: normalizeChromaKey(target.chromaKey), audio: normalizeAudio(target.audio), waiting: normalizeWaiting(target.waiting),
  access: normalizeAccess(target.access),
  };
};
export const normalizeSettings = (settings = {}) => ({
  appName: String(settings.appName || 'AR Studio').trim().slice(0, 60) || 'AR Studio', logoUrl: typeof settings.logoUrl === 'string' ? settings.logoUrl : null,
  defaultTheme: ['system', 'light', 'dark'].includes(settings.defaultTheme) ? settings.defaultTheme : 'system',
  adminPath: isValidAdminPath(settings.adminPath) ? normalizeAdminPath(settings.adminPath) : 'manager', showManagerLink: Boolean(settings.showManagerLink),
  generalWaitingUrl: typeof settings.generalWaitingUrl === 'string' ? settings.generalWaitingUrl : null, generalWaitingVolume: clamp(settings.generalWaitingVolume, 0, 1, 0.7),
  announcement: { enabled: Boolean(settings.announcement?.enabled), title: String(settings.announcement?.title || 'اطلاعیه').slice(0, 80), message: String(settings.announcement?.message || '').slice(0, 1500) },
  maintenance: { enabled: Boolean(settings.maintenance?.enabled), title: String(settings.maintenance?.title || 'در حال به‌روزرسانی').slice(0, 80), message: String(settings.maintenance?.message || 'لطفاً کمی بعد دوباره تلاش کنید.').slice(0, 1500) },
});

export const publicSettings = (settings) => ({
  appName: settings.appName, logoUrl: settings.logoUrl, defaultTheme: settings.defaultTheme, announcement: settings.announcement, maintenance: settings.maintenance,
  generalWaitingUrl: settings.generalWaitingUrl, generalWaitingVolume: settings.generalWaitingVolume,
  showManagerLink: settings.showManagerLink, managerUrl: settings.showManagerLink ? `/${settings.adminPath}` : null,
});
export const adminTarget = (target, views = 0) => ({ ...target, access: { passwordEnabled: target.access.passwordEnabled, hasPassword: Boolean(target.access.passwordHash), userCanSetPassword: target.access.userCanSetPassword }, views });
export const publicTarget = (target) => ({
  id: target.id, name: target.name, path: target.path, ratio: target.ratio, display: target.display, videoMode: target.videoMode, chromaKey: target.chromaKey,
  imageUrl: target.imageUrl, videoUrl: target.videoUrl, webmUrl: target.webmUrl, movUrl: target.movUrl, mindUrl: target.mindUrl,
  audio: target.audio, waiting: target.waiting,
});
