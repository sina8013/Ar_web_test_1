import './styles.css';

const elements = {
  welcome: document.querySelector('#welcome'), targetCover: document.querySelector('#target-cover'), routeError: document.querySelector('#route-error'),
  arView: document.querySelector('#ar-view'), container: document.querySelector('#ar-container'), start: document.querySelector('#start-button'),
  startLabel: document.querySelector('#start-button span'), close: document.querySelector('#close-button'), retry: document.querySelector('#retry-button'),
  scanGuide: document.querySelector('#scan-guide'), foundCard: document.querySelector('#found-card'), errorCard: document.querySelector('#error-card'),
  errorText: document.querySelector('#error-text'), statusText: document.querySelector('#status-text'),
};

let target;
let ARExperience;
let experience;
let waitingAudio;
let starting = false;
const routeMatch = window.location.pathname.match(/^\/ar\/([^/]+)\/?$/i);
const requestedPath = routeMatch ? decodeURIComponent(routeMatch[1]).toLowerCase() : null;

const setState = (state) => {
  elements.arView.dataset.state = state;
  elements.scanGuide.hidden = state === 'found' || state === 'error' || state === 'loading';
  elements.foundCard.classList.toggle('is-visible', state === 'found');
  elements.errorCard.classList.toggle('is-visible', state === 'error');
  if (state === 'scanning') elements.statusText.textContent = 'تصویر هدف را داخل کادر قرار بده';
};

const friendlyCameraError = (error) => {
  if (!window.isSecureContext) return 'برای دسترسی دوربین، صفحه را با HTTPS باز کن.';
  if (error?.name === 'NotAllowedError') return 'اجازه دوربین رد شده؛ آن را از تنظیمات مرورگر فعال کن.';
  if (error?.name === 'NotFoundError') return 'دوربین مناسبی روی این دستگاه پیدا نشد.';
  return 'راه‌اندازی دوربین ممکن نشد. دوباره تلاش کن.';
};

const fetchJson = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(response.status === 404 && requestedPath ? `Path «${requestedPath}» تعریف نشده است.` : 'اطلاعات تجربه دریافت نشد.');
  return response.json();
};

const selectVideoUrl = (item) => {
  if (item?.videoMode !== 'alpha') return item?.videoUrl || '/assets/videos/target-video.mp4';
  const appleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const safari = /Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Android/.test(navigator.userAgent);
  return (appleMobile || safari ? item.movUrl : item.webmUrl) || item.webmUrl || item.movUrl;
};

const createWaitingAudio = (item, general) => {
  const mode = item?.waiting?.mode || 'none';
  const src = mode === 'custom' ? item.waiting.customUrl : mode === 'general' ? general?.generalWaitingUrl : null;
  if (!src) return null;
  const audio = document.createElement('audio');
  audio.src = src;
  audio.loop = true;
  audio.preload = 'auto';
  audio.volume = mode === 'general' ? (general?.generalWaitingVolume ?? 0.7) : (item.waiting?.volume ?? 0.7);
  return audio;
};

const prepareCamera = () => {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return Promise.reject(new Error('camera-unavailable'));
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } },
  });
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

  // These play calls intentionally happen before the first await to unlock sound on iOS.
  waitingAudio?.play().catch(() => undefined);
  experience = new ARExperience({
    container: elements.container,
    targetSrc: target.mindUrl || '/assets/targets/portrait.mind',
    videoSrc: selectVideoUrl(target),
    videoMode: target.videoMode || 'simple',
    chromaKey: target.chromaKey || '#00ff00',
    targetRatio: target.ratio,
    display: target.display,
    audio: target.audio,
    onFound: () => setState('found'),
    onLost: () => setState('scanning'),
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
  } finally {
    starting = false;
  }
};

elements.start.addEventListener('click', startExperience);
elements.close.addEventListener('click', resetExperience);
elements.retry.addEventListener('click', () => { resetExperience(); startExperience(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) resetExperience(); });
window.addEventListener('pagehide', resetExperience);

const bootstrap = async () => {
  elements.start.disabled = true;
  elements.startLabel.textContent = 'در حال دریافت اطلاعات…';
  try {
    const endpoint = requestedPath ? `/api/targets/path/${encodeURIComponent(requestedPath)}` : '/api/targets/active';
    const [loadedTarget, settings, module] = await Promise.all([
      fetchJson(endpoint),
      fetchJson('/api/settings').catch(() => ({})),
      import('./ar/experience.js'),
    ]);
    if (!loadedTarget) throw new Error('هیچ تارگت فعالی تعریف نشده است.');
    target = loadedTarget;
    ARExperience = module.ARExperience;
    elements.targetCover.src = target.imageUrl || '/assets/targets/portrait.jpg';
    elements.targetCover.alt = `تصویر تارگت ${target.name}`;
    waitingAudio = createWaitingAudio(target, settings);
    elements.start.disabled = false;
    elements.startLabel.textContent = 'شروع تجربه';
  } catch (error) {
    elements.routeError.textContent = error.message;
    elements.routeError.hidden = false;
    elements.startLabel.textContent = 'تجربه در دسترس نیست';
  }
};

bootstrap();
