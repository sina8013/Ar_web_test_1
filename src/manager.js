import './manager.css';
import QRCode from 'qrcode';

const $ = (selector) => document.querySelector(selector);
const elements = {
  form: $('#target-form'), name: $('#target-name'), path: $('#target-path'), image: $('#image-input'), video: $('#video-input'),
  webm: $('#webm-input'), mov: $('#mov-input'), imagePreview: $('#image-preview'), videoPreview: $('#video-preview'),
  webmPreview: $('#webm-preview'), movPreview: $('#mov-preview'), videoZone: $('#video-zone'), webmZone: $('#webm-zone'), movZone: $('#mov-zone'),
  chromaField: $('#chroma-field'), chromaKey: $('#chroma-key'), chromaValue: $('#chroma-value'), build: $('#build-button'),
  progress: $('#progress-panel'), progressLabel: $('#progress-label'), progressValue: $('#progress-value'),
  progressBar: $('#progress-bar'), list: $('#target-list'), empty: $('#empty-state'), count: $('#target-count'), toast: $('#toast'),
  qrDialog: $('#qr-dialog'), qrCanvas: $('#qr-canvas'), qrTitle: $('#qr-title'), qrUrl: $('#qr-url'), qrClose: $('#qr-close'), qrDownload: $('#qr-download'),
};

let currentQrUrl = '';
const showQr = async (target) => {
  if (!target.path) return showToast('اول برای این تارگت Path ذخیره کن.', true);
  currentQrUrl = `${window.location.origin}/ar/${encodeURIComponent(target.path)}`;
  elements.qrTitle.textContent = `QR ${target.name}`;
  elements.qrUrl.textContent = currentQrUrl;
  await QRCode.toCanvas(elements.qrCanvas, currentQrUrl, { width: 320, margin: 2, errorCorrectionLevel: 'H', color: { dark: '#0b0d12', light: '#ffffff' } });
  elements.qrDialog.showModal();
};
elements.qrClose.addEventListener('click', () => elements.qrDialog.close());
elements.qrDialog.addEventListener('click', (event) => { if (event.target === elements.qrDialog) elements.qrDialog.close(); });
elements.qrDownload.addEventListener('click', () => {
  const link = document.createElement('a');
  link.download = `ar-qr-${currentQrUrl.split('/').pop() || 'target'}.png`;
  link.href = elements.qrCanvas.toDataURL('image/png');
  link.click();
});

const showToast = (message, error = false) => {
  elements.toast.textContent = message;
  elements.toast.className = `toast is-visible${error ? ' is-error' : ''}`;
  setTimeout(() => { elements.toast.className = 'toast'; }, 3500);
};
const setProgress = (value, label) => {
  const percent = Math.max(0, Math.min(100, Math.round(value)));
  elements.progress.classList.add('is-visible');
  elements.progressLabel.textContent = label;
  elements.progressValue.textContent = `${percent.toLocaleString('fa-IR')}٪`;
  elements.progressBar.style.width = `${percent}%`;
};
const request = async (url, options) => {
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'خطای سرور');
  return body;
};

const previewFile = (input, preview) => {
  const file = input.files[0];
  if (!file) return;
  if (preview.dataset.url) URL.revokeObjectURL(preview.dataset.url);
  preview.dataset.url = URL.createObjectURL(file);
  preview.src = preview.dataset.url;
  preview.parentElement.classList.add('has-preview');
  if (preview instanceof HTMLVideoElement) preview.play().catch(() => undefined);
};
elements.image.addEventListener('change', () => previewFile(elements.image, elements.imagePreview));
elements.video.addEventListener('change', () => previewFile(elements.video, elements.videoPreview));
elements.webm.addEventListener('change', () => previewFile(elements.webm, elements.webmPreview));
elements.mov.addEventListener('change', () => previewFile(elements.mov, elements.movPreview));
elements.chromaKey.addEventListener('input', () => { elements.chromaValue.textContent = elements.chromaKey.value; });

const selectedVideoMode = () => elements.form.elements.videoMode.value;
const updateVideoMode = () => {
  const mode = selectedVideoMode();
  const alpha = mode === 'alpha';
  elements.videoZone.hidden = alpha;
  elements.webmZone.hidden = !alpha;
  elements.movZone.hidden = !alpha;
  elements.chromaField.hidden = mode !== 'chroma';
  elements.video.required = !alpha;
  elements.webm.required = alpha;
  elements.mov.required = alpha;
};
elements.form.querySelectorAll('[name="videoMode"]').forEach((input) => input.addEventListener('change', updateVideoMode));
updateVideoMode();

const imageFromFile = async (file) => {
  const image = new Image();
  const url = URL.createObjectURL(file);
  image.src = url;
  await image.decode();
  URL.revokeObjectURL(url);
  return image;
};

const compileMind = async (file) => {
  setProgress(2, 'در حال بارگذاری موتور رهگیری…');
  const [{ Compiler }, image] = await Promise.all([
    import('mind-ar/dist/mindar-image.prod.js'),
    imageFromFile(file),
  ]);
  const compiler = new Compiler();
  await compiler.compileImageTargets([image], (progress) => setProgress(progress * 0.88, 'استخراج نقاط قابل رهگیری…'));
  setProgress(90, 'ساخت فایل Mind…');
  return { blob: new Blob([compiler.exportData()], { type: 'application/octet-stream' }), ratio: image.height / image.width };
};

elements.form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const image = elements.image.files[0];
  const video = elements.video.files[0];
  const videoMode = selectedVideoMode();
  const videoWebm = elements.webm.files[0];
  const videoMov = elements.mov.files[0];
  if (!image) return showToast('تصویر تارگت را انتخاب کن.', true);
  if (videoMode !== 'alpha' && !video) return showToast('فایل ویدئو را انتخاب کن.', true);
  if (videoMode === 'alpha' && (!videoWebm || !videoMov)) return showToast('هر دو فایل WebM و MOV را انتخاب کن.', true);
  elements.build.disabled = true;
  try {
    const compiled = await compileMind(image);
    setProgress(94, 'در حال ذخیره عکس، ویدئو و Mind…');
    const form = new FormData();
    form.append('name', elements.name.value.trim());
    form.append('path', elements.path.value.trim().toLowerCase());
    form.append('videoMode', videoMode);
    form.append('chromaKey', elements.chromaKey.value);
    form.append('ratio', String(compiled.ratio));
    form.append('image', image);
    if (video) form.append('video', video);
    if (videoWebm) form.append('videoWebm', videoWebm);
    if (videoMov) form.append('videoMov', videoMov);
    form.append('mind', compiled.blob, 'target.mind');
    await request('/api/targets/', { method: 'POST', body: form });
    setProgress(100, 'تارگت با موفقیت ساخته شد');
    showToast('تارگت جدید ساخته و فعال شد.');
    elements.form.reset();
    [elements.imagePreview, elements.videoPreview, elements.webmPreview, elements.movPreview].forEach((preview) => preview.parentElement.classList.remove('has-preview'));
    updateVideoMode();
    await loadTargets();
  } catch (error) {
    showToast(error.message || 'ساخت تارگت انجام نشد.', true);
    setProgress(0, 'ساخت ناموفق بود؛ دوباره تلاش کن.');
  } finally { elements.build.disabled = false; }
});

const createTargetCard = (target) => {
  const card = document.createElement('article');
  card.className = `target-card${target.active ? ' is-active' : ''}`;
  const preview = document.createElement('img');
  preview.src = target.imageUrl;
  preview.alt = target.name;
  const info = document.createElement('div');
  info.className = 'target-info';
  const title = document.createElement('strong');
  title.textContent = target.name;
  const meta = document.createElement('small');
  const modeNames = { simple: 'ساده', chroma: `کروماکی ${target.chromaKey || '#00ff00'}`, alpha: 'Alpha دوفرمتی' };
  meta.textContent = `${new Date(target.createdAt).toLocaleDateString('fa-IR')} · نسبت ${target.ratio.toFixed(2)} · ${modeNames[target.videoMode || 'simple']}`;
  info.append(title, meta);
  if (target.active) { const badge = document.createElement('em'); badge.textContent = 'فعال'; info.append(badge); }
  const pathEditor = document.createElement('div');
  pathEditor.className = 'target-path-editor';
  const prefix = document.createElement('span');
  prefix.textContent = '/ar/';
  const pathInput = document.createElement('input');
  pathInput.dir = 'ltr';
  pathInput.value = target.path || '';
  pathInput.placeholder = 'path خالی است';
  pathInput.maxLength = 64;
  const savePath = document.createElement('button');
  savePath.type = 'button';
  savePath.textContent = 'ذخیره Path';
  const openPath = document.createElement('a');
  openPath.textContent = 'بازکردن';
  openPath.target = '_blank';
  openPath.rel = 'noopener';
  const updateOpenLink = () => {
    const value = pathInput.value.trim().toLowerCase();
    openPath.href = value ? `/ar/${encodeURIComponent(value)}` : '#';
    openPath.hidden = !value;
  };
  let qrButton;
  updateOpenLink();
  savePath.addEventListener('click', async () => {
    try {
      const updated = await request(`/api/targets/${target.id}/path`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: pathInput.value }),
      });
      pathInput.value = updated.path;
      target.path = updated.path;
      if (qrButton) qrButton.disabled = !updated.path;
      updateOpenLink();
      showToast(updated.path ? 'Path یکتا ذخیره شد.' : 'Path تارگت خالی شد.');
    } catch (error) { showToast(error.message, true); }
  });
  pathInput.addEventListener('input', updateOpenLink);
  pathEditor.append(prefix, pathInput, savePath, openPath);
  const actions = document.createElement('div');
  actions.className = 'target-actions';
  qrButton = document.createElement('button');
  qrButton.type = 'button';
  qrButton.textContent = 'QR و دانلود';
  qrButton.disabled = !target.path;
  qrButton.addEventListener('click', () => showQr({ ...target, path: pathInput.value.trim().toLowerCase() }));
  actions.append(qrButton);
  if (!target.active) {
    const activate = document.createElement('button');
    activate.textContent = 'فعال‌کردن';
    activate.addEventListener('click', async () => {
      await request(`/api/targets/${target.id}/activate`, { method: 'PUT' });
      showToast('تارگت فعال تغییر کرد.');
      loadTargets();
    });
    actions.append(activate);
  }
  const remove = document.createElement('button');
  remove.className = 'danger';
  remove.textContent = 'حذف';
  remove.addEventListener('click', async () => {
    if (!window.confirm(`تارگت «${target.name}» و فایل‌هایش حذف شود؟`)) return;
    await request(`/api/targets/${target.id}`, { method: 'DELETE' });
    showToast('تارگت حذف شد.');
    loadTargets();
  });
  actions.append(remove);
  const settings = document.createElement('details');
  settings.className = 'target-display-settings';
  const summary = document.createElement('summary');
  summary.textContent = 'تنظیم نحوه نمایش ویدئو';
  const controls = document.createElement('div');
  controls.className = 'display-controls';
  const display = target.display || { opacity: 1, scale: 1.045, feather: 0.055 };
  const makeSlider = (label, key, min, max, step, formatter) => {
    const wrapper = document.createElement('label');
    wrapper.className = 'display-control';
    const sliderTitle = document.createElement('span'); sliderTitle.textContent = label;
    const output = document.createElement('output');
    const input = document.createElement('input');
    input.type = 'range'; input.min = min; input.max = max; input.step = step; input.value = display[key];
    const update = () => { output.value = formatter(Number(input.value)); output.textContent = output.value; };
    input.addEventListener('input', update); update();
    wrapper.append(sliderTitle, output, input);
    return { wrapper, input };
  };
  const opacity = makeSlider('شفافیت ویدئو', 'opacity', 0.1, 1, 0.05, (value) => `${Math.round(value * 100)}%`);
  const scale = makeSlider('اندازه ویدئو', 'scale', 0.8, 1.35, 0.01, (value) => `${value.toFixed(2)}×`);
  const feather = makeSlider('محو شدن حاشیه', 'feather', 0, 0.2, 0.005, (value) => `${Math.round(value * 100)}%`);
  controls.append(opacity.wrapper, scale.wrapper, feather.wrapper);
  const saveDisplay = document.createElement('button');
  saveDisplay.type = 'button'; saveDisplay.className = 'display-save'; saveDisplay.textContent = 'ذخیره تنظیم نمایش';
  saveDisplay.addEventListener('click', async () => {
    try {
      const updated = await request(`/api/targets/${target.id}/display`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ opacity: opacity.input.value, scale: scale.input.value, feather: feather.input.value }),
      });
      target.display = updated.display;
      showToast('تنظیمات نمایش ذخیره شد.');
    } catch (error) { showToast(error.message, true); }
  });
  settings.append(summary, controls, saveDisplay);
  card.append(preview, info, pathEditor, actions, settings);
  return card;
};

async function loadTargets() {
  try {
    const targets = await request('/api/targets/');
    elements.list.replaceChildren(...targets.map(createTargetCard));
    elements.empty.hidden = targets.length > 0;
    elements.count.textContent = `${targets.length.toLocaleString('fa-IR')} تارگت ذخیره شده`;
  } catch (error) { showToast(error.message, true); }
}

loadTargets();
