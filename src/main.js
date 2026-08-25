import './styles.css';

const $ = (selector) => document.querySelector(selector);
const elements = {
  welcome: $('#welcome'), targetCover: $('#target-cover'), routeError: $('#route-error'), arView: $('#ar-view'), container: $('#ar-container'),
  start: $('#start-button'), startLabel: $('#start-button span'), close: $('#close-button'), retry: $('#retry-button'), scanGuide: $('#scan-guide'),
  foundCard: $('#found-card'), errorCard: $('#error-card'), errorText: $('#error-text'), statusText: $('#status-text'), maintenance: $('#maintenance-view'),
  maintenanceTitle: $('#maintenance-title'), maintenanceMessage: $('#maintenance-message'), notice: $('#notice-dialog'), noticeTitle: $('#notice-title'),
  noticeMessage: $('#notice-message'), noticeClose: $('#notice-close'), noticeConfirm: $('#notice-confirm'), passwordDialog: $('#password-dialog'),
  passwordForm: $('#card-password-form'), passwordInput: $('#card-password-input'), passwordError: $('#password-error'), appName: $('#app-name'),
  passwordConfirm: $('#card-password-confirm'), passwordTitle: $('#password-title'), passwordDescription: $('#password-description'), passwordEyebrow: $('#password-eyebrow'), passwordSubmitLabel: $('#password-submit-label'),
  appLogo: $('#app-logo'), appLogoFallback: $('#app-logo-fallback'), themeToggle: $('#theme-toggle'), themeColor: $('meta[name="theme-color"]'),
  installBanner: $('#install-banner'), installButton: $('#install-button'), installHint: $('#install-hint'), installDismiss: $('#install-dismiss'),
  installDialog: $('#install-dialog'), installDialogClose: $('#install-dialog-close'), installDialogDone: $('#install-dialog-done'),
  managerLinkSlot: $('#manager-link-slot'),
};

let target;
let settings = {};
let ARExperience;
let experience;
let waitingAudio;
let starting = false;
const query = new URLSearchParams(window.location.search);
const urlName = String(query.get('name') || '').trim().toLowerCase();
const requestedCollection = String(query.get('collection') || '').trim().toLowerCase();
const requestedName = requestedCollection ? '' : urlName || String(localStorage.getItem('last-ar-name') || '').trim().toLowerCase();
const isCollection = Boolean(requestedCollection);
if (!urlName && !isCollection && requestedName && location.pathname === '/ar') history.replaceState(null, '', `/ar?name=${encodeURIComponent(requestedName)}`);

let deferredInstallPrompt;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isAppleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const showInstallBanner = (apple = false) => {
  if (isStandalone()) return;
  elements.installHint.textContent = apple ? 'از منوی Share به Home Screen اضافه کنید' : 'دسترسی سریع و نمایش تمام‌صفحه';
  elements.installButton.textContent = apple ? 'راهنما' : 'نصب';
  elements.installBanner.hidden = false;
};
const hideInstallBanner = () => {
  elements.installBanner.hidden = true;
};
window.addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); deferredInstallPrompt = event; showInstallBanner(false); });
window.addEventListener('appinstalled', () => { deferredInstallPrompt = undefined; hideInstallBanner(); });
elements.installButton.addEventListener('click', async () => {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const result = await deferredInstallPrompt.userChoice;
    if (result.outcome === 'accepted') hideInstallBanner();
    deferredInstallPrompt = undefined;
    return;
  }
  elements.installDialog.showModal();
});
elements.installDismiss.addEventListener('click', () => hideInstallBanner());
[elements.installDialogClose, elements.installDialogDone].forEach((button) => button.addEventListener('click', () => elements.installDialog.close()));
if (isAppleMobile() && /Safari/.test(navigator.userAgent) && !/CriOS|FxiOS|OPiOS/.test(navigator.userAgent)) showInstallBanner(true);
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined));

const requestJson = async (url, options = {}) => {
  const response = await fetch(url, { credentials: 'same-origin', ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || 'اطلاعات تجربه دریافت نشد.');
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return body;
};
const resolveTheme = (choice) => choice === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : choice;
const applyTheme = (choice = 'system', remember = false) => {
  const resolved = resolveTheme(choice);
  document.documentElement.dataset.theme = resolved;
  elements.themeColor.content = resolved === 'light' ? '#f2f4fb' : '#05060b';
  if (remember) localStorage.setItem('ar-theme', resolved);
};
elements.themeToggle.addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true));
const applyBrand = (config) => {
  document.title = config.appName || 'AR Studio';
  elements.appName.textContent = config.appName || 'AR Studio';
  if (config.logoUrl) {
    elements.appLogo.src = config.logoUrl;
    elements.appLogo.hidden = false;
    elements.appLogoFallback.hidden = true;
  }
};
const showMaintenance = (config) => {
  elements.maintenanceTitle.textContent = config.maintenance?.title || 'در حال به‌روزرسانی';
  elements.maintenanceMessage.textContent = config.maintenance?.message || 'لطفاً کمی بعد دوباره تلاش کنید.';
  elements.maintenance.hidden = false;
  elements.welcome.hidden = true;
};
const showAnnouncement = () => {
  const announcement = settings.announcement;
  if (!announcement?.enabled || !announcement.message) return;
  const key = `announcement:${announcement.title}:${announcement.message}`;
  if (sessionStorage.getItem(key)) return;
  elements.noticeTitle.textContent = announcement.title || 'اطلاعیه';
  elements.noticeMessage.textContent = announcement.message;
  const close = () => { sessionStorage.setItem(key, '1'); elements.notice.close(); };
  elements.noticeClose.onclick = close;
  elements.noticeConfirm.onclick = close;
  elements.notice.showModal();
};
const applyManagerLink = (config) => {
  elements.managerLinkSlot.replaceChildren();
  if (!config.showManagerLink || !config.managerUrl) return;
  const link = document.createElement('a'); link.className = 'manager-link'; link.href = config.managerUrl; link.textContent = 'مدیریت تصویرها و ویدئوها';
  elements.managerLinkSlot.append(link);
};
const setState = (state) => {
  elements.arView.dataset.state = state;
  elements.scanGuide.hidden = ['found', 'error', 'loading'].includes(state);
  elements.foundCard.classList.toggle('is-visible', state === 'found');
  elements.errorCard.classList.toggle('is-visible', state === 'error');
  if (state === 'scanning') elements.statusText.textContent = 'تصویر هدف را داخل کادر قرار بده';
};
const friendlyCameraError = (error) => {
  if (!window.isSecureContext) return 'برای دسترسی دوربین، صفحه را با HTTPS باز کنید.';
  if (error?.name === 'NotAllowedError') return 'اجازه دوربین رد شده؛ در Settings مرورگر دسترسی Camera را فعال کنید.';
  if (error?.name === 'NotFoundError') return 'دوربین مناسبی روی این دستگاه پیدا نشد.';
  return 'راه‌اندازی دوربین ممکن نشد. دوباره تلاش کنید.';
};
const selectVideoUrl = (item) => {
  if (item?.videoMode !== 'alpha') return item?.videoUrl;
  const appleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const safari = /Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Android/.test(navigator.userAgent);
  return (appleMobile || safari ? item.movUrl : item.webmUrl) || item.webmUrl || item.movUrl;
};
const createWaitingAudio = (item, config) => {
  const mode = item?.waiting?.mode || 'none';
  const src = mode === 'custom' ? item.waiting.customUrl : mode === 'general' ? config.generalWaitingUrl : null;
  if (!src) return null;
  const audio = new Audio(src);
  audio.loop = true;
  audio.preload = 'auto';
  audio.volume = mode === 'general' ? (config.generalWaitingVolume ?? 0.7) : (item.waiting?.volume ?? 0.7);
  return audio;
};
const prepareCamera = () => {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return Promise.reject(new Error('camera-unavailable'));
  return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } } });
};
const stopWaitingAudio = () => {
  if (!waitingAudio) return;
  waitingAudio.pause();
  waitingAudio.currentTime = 0;
};
const resetExperience = () => {
  starting = false;
  experience?.stop();
  experience = null;
  stopWaitingAudio();
  elements.container.replaceChildren();
  elements.welcome.classList.remove('is-leaving');
  elements.arView.classList.remove('is-active');
  elements.start.disabled = !target;
  elements.startLabel.textContent = 'شروع تجربه';
  setState('loading');
};
const startExperience = async () => {
  if (starting || !target || !ARExperience) return;
  starting = true;
  elements.start.disabled = true;
  elements.startLabel.textContent = 'در حال آماده‌سازی…';
  elements.arView.classList.add('is-active');
  setState('loading');
  // These calls remain inside the click gesture for Safari/iOS autoplay and permission rules.
  waitingAudio?.play().catch(() => undefined);
  experience = isCollection
    ? new ARExperience({
      container: elements.container, targetSrc: target.mindUrl, maxTrack: target.maxTrack, audio: target.audio,
      targets: target.targets.map((item) => ({ ...item, videoSrc: selectVideoUrl(item) })),
      onFound: (_index, item) => { elements.statusText.textContent = item.name; setState('found'); },
      onLost: (_index, _item, remaining) => setState(remaining ? 'found' : 'scanning'),
      onError: (error) => { elements.errorText.textContent = friendlyCameraError(error); setState('error'); },
    })
    : new ARExperience({
      container: elements.container, targetSrc: target.mindUrl, videoSrc: selectVideoUrl(target), videoMode: target.videoMode || 'simple',
      chromaKey: target.chromaKey || '#00ff00', targetRatio: target.ratio, display: target.display, audio: target.audio,
      onFound: () => setState('found'), onLost: () => setState('scanning'),
      onError: (error) => { elements.errorText.textContent = friendlyCameraError(error); setState('error'); },
    });
  experience.unlockMedia();
  try {
    const cameraStream = await prepareCamera();
    experience.cameraStream = cameraStream;
    await experience.start();
    stopWaitingAudio();
    setState('scanning');
    elements.welcome.classList.add('is-leaving');
  } catch (error) {
    stopWaitingAudio();
    experience?.stop();
    experience = null;
    elements.errorText.textContent = friendlyCameraError(error);
    elements.welcome.classList.add('is-leaving');
    setState('error');
  } finally { starting = false; }
};
const loadTarget = async () => {
  if (isCollection) return requestJson(`/api/public/collection?collection=${encodeURIComponent(requestedCollection)}`);
  if (!requestedName) throw new Error('لینک کارت یا کالکشن کامل نیست؛ آن را از QR یا پنل مدیریت باز کنید.');
  return requestJson(`/api/public/target?name=${encodeURIComponent(requestedName)}`);
};
const finishTargetLoad = async (loadedTarget) => {
  target = loadedTarget;
  if (isCollection) {
    ({ CollectionARExperience: ARExperience } = await import('./ar/collection-experience.js'));
    elements.targetCover.src = target.coverUrl; elements.targetCover.alt = `تصویر کالکشن ${target.name}`; waitingAudio = null;
  } else {
    localStorage.setItem('last-ar-name', target.path); ({ ARExperience } = await import('./ar/experience.js'));
    elements.targetCover.src = target.imageUrl; elements.targetCover.alt = `تصویر تارگت ${target.name}`; waitingAudio = createWaitingAudio(target, settings);
  }
  elements.start.disabled = false;
  elements.startLabel.textContent = 'شروع تجربه';
  showAnnouncement();
};
let passwordDialogMode = 'unlock';
const showPasswordDialog = (mode) => {
  passwordDialogMode = mode;
  const claim = mode === 'claim';
  const resourceLabel = isCollection ? 'کالکشن' : 'کارت';
  elements.passwordEyebrow.textContent = claim ? `اولین ورود به ${resourceLabel}` : `${resourceLabel} محافظت‌شده`;
  elements.passwordTitle.textContent = claim ? 'رمز دلخواهتان را بسازید' : 'ورود به تجربه';
  elements.passwordDescription.textContent = claim ? `این ${resourceLabel} هنوز رمز ندارد. رمز دلخواه خودتان را تعیین کنید؛ این کار فقط یک‌بار امکان‌پذیر است.` : `برای بازکردن این ${resourceLabel} رمز آن را وارد کنید.`;
  elements.passwordInput.autocomplete = claim ? 'new-password' : 'current-password';
  elements.passwordInput.value = ''; elements.passwordConfirm.value = '';
  elements.passwordConfirm.hidden = !claim; elements.passwordConfirm.required = claim;
  elements.passwordSubmitLabel.textContent = claim ? 'ساخت رمز و ورود' : 'بازکردن کارت';
  elements.passwordError.hidden = true;
  elements.passwordDialog.showModal();
};
elements.passwordForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  elements.passwordError.hidden = true;
  try {
    const claim = passwordDialogMode === 'claim';
    if (claim && elements.passwordInput.value !== elements.passwordConfirm.value) throw new Error('تکرار رمز یکسان نیست.');
    const endpointRoot = isCollection ? '/api/public/collection' : '/api/public/target';
    const identity = isCollection ? { collection: requestedCollection } : { name: requestedName };
    await requestJson(`${endpointRoot}/${claim ? 'claim-password' : 'unlock'}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...identity, password: elements.passwordInput.value, passwordConfirm: elements.passwordConfirm.value }) });
    elements.passwordDialog.close();
    await finishTargetLoad(await loadTarget());
  } catch (error) {
    elements.passwordError.textContent = error.message;
    elements.passwordError.hidden = false;
  }
});
elements.start.addEventListener('click', startExperience);
elements.close.addEventListener('click', resetExperience);
elements.retry.addEventListener('click', () => { resetExperience(); startExperience(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) resetExperience(); });
window.addEventListener('pagehide', resetExperience);

const bootstrap = async () => {
  elements.start.disabled = true;
  elements.startLabel.textContent = 'در حال دریافت اطلاعات…';
  try {
    settings = await requestJson('/api/public/config');
    applyTheme(localStorage.getItem('ar-theme') || settings.defaultTheme || 'system');
    applyBrand(settings);
    applyManagerLink(settings);
    if (settings.maintenance?.enabled) return showMaintenance(settings);
    try { await finishTargetLoad(await loadTarget()); }
    catch (error) {
      if (error.status === 423 || error.status === 428) {
        showPasswordDialog(error.status === 428 ? 'claim' : 'unlock');
        elements.startLabel.textContent = 'کارت قفل است';
        return;
      }
      throw error;
    }
  } catch (error) {
    if (error.status === 503 && error.body?.settings) {
      settings = error.body.settings;
      applyBrand(settings);
      return showMaintenance(settings);
    }
    elements.routeError.textContent = error.message;
    elements.routeError.hidden = false;
    elements.startLabel.textContent = 'تجربه در دسترس نیست';
  }
};
bootstrap();
