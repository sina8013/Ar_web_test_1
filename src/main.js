import './styles.css';

const elements = {
  welcome: document.querySelector('#welcome'), targetCover: document.querySelector('#target-cover'), routeError: document.querySelector('#route-error'),
  arView: document.querySelector('#ar-view'), container: document.querySelector('#ar-container'), start: document.querySelector('#start-button'),
  startLabel: document.querySelector('#start-button span'), close: document.querySelector('#close-button'), retry: document.querySelector('#retry-button'),
  scanGuide: document.querySelector('#scan-guide'), foundCard: document.querySelector('#found-card'), errorCard: document.querySelector('#error-card'),
  errorText: document.querySelector('#error-text'), statusText: document.querySelector('#status-text'),
};

let experience;
let experiencePromise;
let enteredExperience = false;
const routeMatch = window.location.pathname.match(/^\/ar\/([^/]+)\/?$/i);
const requestedPath = routeMatch ? decodeURIComponent(routeMatch[1]).toLowerCase() : null;

const setState = (state) => {
  elements.arView.dataset.state = state;
  elements.scanGuide.hidden = state === 'found' || state === 'error';
  elements.foundCard.classList.toggle('is-visible', state === 'found');
  elements.errorCard.classList.toggle('is-visible', state === 'error');
  if (state === 'scanning') elements.statusText.textContent = 'تصویر هدف را داخل کادر قرار بده';
};
const friendlyCameraError = (error) => {
  if (!window.isSecureContext) return 'برای دسترسی دوربین، صفحه را با HTTPS باز کن.';
  if (error?.name === 'NotAllowedError') return 'اجازه دوربین رد شده؛ آن را از تنظیمات مرورگر فعال کن.';
  if (error?.name === 'NotFoundError') return 'دوربین مناسبی روی این دستگاه پیدا نشد.';
  return 'راه‌اندازی دوربین ممکن نشد. صفحه را تازه‌سازی و دوباره امتحان کن.';
};
const fetchTarget = async () => {
  const endpoint = requestedPath ? `/api/targets/path/${encodeURIComponent(requestedPath)}` : '/api/targets/active';
  const response = await fetch(endpoint);
  if (!response.ok) {
    if (requestedPath && response.status === 404) throw new Error(`Path «${requestedPath}» تعریف نشده است.`);
    throw new Error('اطلاعات تارگت دریافت نشد.');
  }
  const target = await response.json();
  if (!target && requestedPath) throw new Error(`Path «${requestedPath}» تعریف نشده است.`);
  return target;
};
const prepareCamera = () => {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return Promise.resolve(null);
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } },
  });
};
const selectVideoUrl = (target) => {
  if (target?.videoMode !== 'alpha') return target?.videoUrl || '/assets/videos/target-video.mp4';
  const userAgent = navigator.userAgent;
  const isAppleMobile = /iPad|iPhone|iPod/.test(userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(userAgent) && !/Chrome|Chromium|Android/.test(userAgent);
  return (isAppleMobile || isSafari ? target.movUrl : target.webmUrl) || target.webmUrl || target.movUrl;
};

const prepareExperience = () => {
  if (experiencePromise) return experiencePromise;
  elements.start.disabled = true;
  elements.startLabel.textContent = 'در حال آماده‌سازی…';
  elements.arView.classList.add('is-active');
  setState('loading');
  experiencePromise = (async () => {
    const [target, { ARExperience }] = await Promise.all([fetchTarget(), import('./ar/experience.js')]);
    elements.targetCover.src = target?.imageUrl || '/assets/targets/portrait.jpg';
    elements.targetCover.alt = target ? `تصویر تارگت ${target.name}` : 'تصویر تارگت این تجربه';
    const cameraStream = await prepareCamera();
    experience = new ARExperience({
      container: elements.container,
      targetSrc: target?.mindUrl || '/assets/targets/portrait.mind',
      videoSrc: selectVideoUrl(target),
      videoMode: target?.videoMode || 'simple',
      chromaKey: target?.chromaKey || '#00ff00',
      targetRatio: target?.ratio,
      display: target?.display,
      cameraStream,
      onFound: () => setState('found'),
      onLost: () => setState('scanning'),
      onError: (error) => { elements.errorText.textContent = friendlyCameraError(error); setState('error'); },
    });
    await experience.start();
    setState('scanning');
    elements.start.disabled = false;
    elements.startLabel.textContent = 'شروع تجربه';
    return experience;
  })().catch((error) => {
    elements.routeError.textContent = requestedPath ? error.message : friendlyCameraError(error);
    elements.routeError.hidden = false;
    elements.startLabel.textContent = 'آماده‌سازی ناموفق بود';
    elements.start.disabled = true;
    return null;
  });
  return experiencePromise;
};

const enterAR = async () => {
  if (elements.start.disabled) return;
  const prepared = await experiencePromise;
  enteredExperience = true;
  prepared.unlockPlayback();
  elements.welcome.classList.add('is-leaving');
};
const resetExperience = ({ restart = true } = {}) => {
  experience?.stop();
  experience = null;
  experiencePromise = null;
  enteredExperience = false;
  elements.container.replaceChildren();
  elements.welcome.classList.remove('is-leaving');
  elements.arView.classList.remove('is-active');
  setState('loading');
  if (restart) prepareExperience();
};

elements.start.addEventListener('click', enterAR);
elements.close.addEventListener('click', () => resetExperience());
elements.retry.addEventListener('click', () => resetExperience());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) resetExperience({ restart: false });
  else prepareExperience();
});

prepareExperience();
