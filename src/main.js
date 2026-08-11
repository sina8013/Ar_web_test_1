import './styles.css';

const elements = {
  welcome: document.querySelector('#welcome'),
  arView: document.querySelector('#ar-view'),
  container: document.querySelector('#ar-container'),
  start: document.querySelector('#start-button'),
  close: document.querySelector('#close-button'),
  retry: document.querySelector('#retry-button'),
  scanGuide: document.querySelector('#scan-guide'),
  foundCard: document.querySelector('#found-card'),
  errorCard: document.querySelector('#error-card'),
  errorText: document.querySelector('#error-text'),
  statusText: document.querySelector('#status-text'),
};

let experience;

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

const startAR = async () => {
  elements.welcome.classList.add('is-leaving');
  elements.arView.classList.add('is-active');
  setState('loading');
  elements.statusText.textContent = 'در حال آماده‌سازی دوربین…';
  elements.start.disabled = true;

  experience?.stop();
  const [{ ARExperience }, activeTarget] = await Promise.all([
    import('./ar/experience.js'),
    fetch('/api/targets/active').then((response) => response.ok ? response.json() : null).catch(() => null),
  ]);
  experience = new ARExperience({
    container: elements.container,
    targetSrc: activeTarget?.mindUrl || '/assets/targets/portrait.mind',
    videoSrc: activeTarget?.videoUrl || '/assets/videos/target-video.mp4',
    targetRatio: activeTarget?.ratio,
    onFound: () => setState('found'),
    onLost: () => setState('scanning'),
    onError: (error) => {
      elements.errorText.textContent = friendlyCameraError(error);
      setState('error');
    },
  });

  try {
    await experience.start();
    setState('scanning');
  } catch {
    // The experience reports a localized error via onError.
  } finally {
    elements.start.disabled = false;
  }
};

const closeAR = () => {
  experience?.stop();
  elements.arView.classList.remove('is-active');
  elements.welcome.classList.remove('is-leaving');
  setState('scanning');
};

elements.start.addEventListener('click', startAR);
elements.retry.addEventListener('click', startAR);
elements.close.addEventListener('click', closeAR);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && elements.arView.classList.contains('is-active')) closeAR();
});
