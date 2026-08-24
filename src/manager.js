import './manager.css';
import QRCode from 'qrcode';

const $ = (selector) => document.querySelector(selector);
const elements = {
  form: $('#target-form'), name: $('#target-name'), path: $('#target-path'), image: $('#image-input'), video: $('#video-input'), webm: $('#webm-input'), mov: $('#mov-input'),
  imagePreview: $('#image-preview'), videoPreview: $('#video-preview'), webmPreview: $('#webm-preview'), movPreview: $('#mov-preview'),
  videoZone: $('#video-zone'), webmZone: $('#webm-zone'), movZone: $('#mov-zone'), chromaField: $('#chroma-field'), chromaKey: $('#chroma-key'), chromaValue: $('#chroma-value'),
  build: $('#build-button'), progress: $('#progress-panel'), progressLabel: $('#progress-label'), progressValue: $('#progress-value'), progressBar: $('#progress-bar'),
  list: $('#target-list'), empty: $('#empty-state'), count: $('#target-count'), toast: $('#toast'),
  qrDialog: $('#qr-dialog'), qrCanvas: $('#qr-canvas'), qrTitle: $('#qr-title'), qrUrl: $('#qr-url'), qrClose: $('#qr-close'), qrDownload: $('#qr-download'), qrOpen: $('#qr-open'),
  settingsDialog: $('#settings-dialog'), settingsForm: $('#settings-form'), settingsTitle: $('#settings-title'), settingsClose: $('#settings-close'), settingsPath: $('#settings-path'), settingsActive: $('#settings-active'), settingsDelete: $('#settings-delete'),
  displayControls: $('#display-controls'), fadeEnabled: $('#fade-enabled'), fadeDuration: $('#fade-duration'), fadeDurationOutput: $('#fade-duration-output'),
  audioSource: $('#audio-source'), audioBehavior: $('#audio-behavior'), audioVolume: $('#audio-volume'), audioVolumeOutput: $('#audio-volume-output'), customAudioRow: $('#custom-audio-row'), customAudio: $('#custom-audio'), customAudioCurrent: $('#custom-audio-current'), removeCustomAudio: $('#remove-custom-audio'),
  waitingMode: $('#waiting-mode'), waitingVolume: $('#waiting-volume'), waitingVolumeOutput: $('#waiting-volume-output'), waitingAudioRow: $('#waiting-audio-row'), waitingAudio: $('#waiting-audio'), waitingAudioCurrent: $('#waiting-audio-current'), removeWaitingAudio: $('#remove-waiting-audio'),
  generalButton: $('#general-audio-button'), generalDialog: $('#general-dialog'), generalForm: $('#general-form'), generalClose: $('#general-close'), generalAudio: $('#general-audio'), generalAudioCurrent: $('#general-audio-current'), removeGeneralAudio: $('#remove-general-audio'), generalVolume: $('#general-volume'), generalVolumeOutput: $('#general-volume-output'),
};

let targets = [];
let editingTarget = null;
let currentQrUrl = '';
let toastTimer;

const showToast = (message, error = false) => {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.className = `toast is-visible${error ? ' is-error' : ''}`;
  toastTimer = setTimeout(() => { elements.toast.className = 'toast'; }, 3500);
};
const request = async (url, options) => {
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'خطای سرور');
  return body;
};
const closeOnBackdrop = (dialog) => dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });

const setProgress = (value, label) => {
  const percent = Math.max(0, Math.min(100, Math.round(value)));
  elements.progress.classList.add('is-visible');
  elements.progressLabel.textContent = label;
  elements.progressValue.textContent = `${percent.toLocaleString('fa-IR')}٪`;
  elements.progressBar.style.width = `${percent}%`;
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
[[elements.image, elements.imagePreview], [elements.video, elements.videoPreview], [elements.webm, elements.webmPreview], [elements.mov, elements.movPreview]].forEach(([input, preview]) => input.addEventListener('change', () => previewFile(input, preview)));
elements.chromaKey.addEventListener('input', () => { elements.chromaValue.textContent = elements.chromaKey.value; });

const selectedVideoMode = () => elements.form.elements.videoMode.value;
const updateVideoMode = () => {
  const alpha = selectedVideoMode() === 'alpha';
  elements.videoZone.hidden = alpha; elements.webmZone.hidden = !alpha; elements.movZone.hidden = !alpha;
  elements.chromaField.hidden = selectedVideoMode() !== 'chroma';
  elements.video.required = !alpha; elements.webm.required = alpha; elements.mov.required = alpha;
};
elements.form.querySelectorAll('[name="videoMode"]').forEach((input) => input.addEventListener('change', updateVideoMode));
updateVideoMode();

const imageFromFile = async (file) => {
  const image = new Image(); const url = URL.createObjectURL(file); image.src = url;
  await image.decode(); URL.revokeObjectURL(url); return image;
};
const compileMind = async (file) => {
  setProgress(2, 'در حال بارگذاری موتور رهگیری…');
  const [{ Compiler }, image] = await Promise.all([import('mind-ar/dist/mindar-image.prod.js'), imageFromFile(file)]);
  const compiler = new Compiler();
  await compiler.compileImageTargets([image], (progress) => setProgress(progress * 0.88, 'استخراج نقاط قابل رهگیری…'));
  setProgress(90, 'ساخت فایل Mind…');
  return { blob: new Blob([compiler.exportData()], { type: 'application/octet-stream' }), ratio: image.height / image.width };
};

elements.form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const image = elements.image.files[0]; const video = elements.video.files[0]; const videoMode = selectedVideoMode();
  const videoWebm = elements.webm.files[0]; const videoMov = elements.mov.files[0];
  if (!image) return showToast('تصویر تارگت را انتخاب کن.', true);
  if (videoMode !== 'alpha' && !video) return showToast('فایل ویدئو را انتخاب کن.', true);
  if (videoMode === 'alpha' && (!videoWebm || !videoMov)) return showToast('هر دو فایل WebM و MOV را انتخاب کن.', true);
  elements.build.disabled = true;
  try {
    const compiled = await compileMind(image); setProgress(94, 'در حال ذخیره فایل‌ها…');
    const form = new FormData();
    form.append('name', elements.name.value.trim()); form.append('path', elements.path.value.trim().toLowerCase()); form.append('videoMode', videoMode); form.append('chromaKey', elements.chromaKey.value); form.append('ratio', String(compiled.ratio)); form.append('image', image);
    if (video) form.append('video', video); if (videoWebm) form.append('videoWebm', videoWebm); if (videoMov) form.append('videoMov', videoMov); form.append('mind', compiled.blob, 'target.mind');
    await request('/api/targets/', { method: 'POST', body: form });
    setProgress(100, 'تارگت با موفقیت ساخته شد'); showToast('تارگت جدید ساخته و فعال شد.'); elements.form.reset();
    [elements.imagePreview, elements.videoPreview, elements.webmPreview, elements.movPreview].forEach((preview) => preview.parentElement.classList.remove('has-preview'));
    updateVideoMode(); await loadTargets();
  } catch (error) { showToast(error.message || 'ساخت تارگت انجام نشد.', true); setProgress(0, 'ساخت ناموفق بود؛ دوباره تلاش کن.'); }
  finally { elements.build.disabled = false; }
});

const showQr = async (target) => {
  if (!target.path) return showToast('اول در تنظیمات Path را ذخیره کن.', true);
  currentQrUrl = `${window.location.origin}/ar/${encodeURIComponent(target.path)}`;
  elements.qrTitle.textContent = `QR ${target.name}`; elements.qrUrl.textContent = currentQrUrl; elements.qrOpen.href = currentQrUrl;
  await QRCode.toCanvas(elements.qrCanvas, currentQrUrl, { width: 320, margin: 2, errorCorrectionLevel: 'H', color: { dark: '#0b0d12', light: '#ffffff' } });
  elements.qrDialog.showModal();
};
elements.qrClose.addEventListener('click', () => elements.qrDialog.close()); closeOnBackdrop(elements.qrDialog);
elements.qrDownload.addEventListener('click', () => { const link = document.createElement('a'); link.download = `ar-qr-${currentQrUrl.split('/').pop() || 'target'}.png`; link.href = elements.qrCanvas.toDataURL('image/png'); link.click(); });

const slider = (label, id, min, max, step, formatter) => {
  const wrapper = document.createElement('label'); wrapper.className = 'range-control';
  const title = document.createElement('span'); title.textContent = label;
  const output = document.createElement('output'); const input = document.createElement('input');
  input.id = id; input.name = id; input.type = 'range'; input.min = min; input.max = max; input.step = step;
  const update = () => { output.textContent = formatter(Number(input.value)); }; input.addEventListener('input', update);
  wrapper.append(title, output, input); return { wrapper, input, update };
};
const opacity = slider('شفافیت ویدئو', 'opacity', 0.1, 1, 0.05, (v) => `${Math.round(v * 100)}٪`);
const scale = slider('اندازه ویدئو', 'scale', 0.8, 1.35, 0.01, (v) => `${v.toFixed(2)}×`);
const feather = slider('محو شدن حاشیه', 'feather', 0, 0.2, 0.005, (v) => `${Math.round(v * 100)}٪`);
elements.displayControls.append(opacity.wrapper, scale.wrapper, feather.wrapper);
const bindVolume = (input, output, suffix = '٪') => { const update = () => { output.textContent = `${Math.round(Number(input.value) * 100)}${suffix}`; }; input.addEventListener('input', update); return update; };
const updateAudioVolume = bindVolume(elements.audioVolume, elements.audioVolumeOutput);
const updateWaitingVolume = bindVolume(elements.waitingVolume, elements.waitingVolumeOutput);
const updateGeneralVolume = bindVolume(elements.generalVolume, elements.generalVolumeOutput);
const updateFadeDuration = () => { elements.fadeDurationOutput.textContent = `${Number(elements.fadeDuration.value).toFixed(1)} ثانیه`; };
elements.fadeDuration.addEventListener('input', updateFadeDuration);
const updateConditionalRows = () => { elements.customAudioRow.hidden = elements.audioSource.value !== 'custom'; elements.waitingAudioRow.hidden = elements.waitingMode.value !== 'custom'; };
elements.audioSource.addEventListener('change', updateConditionalRows); elements.waitingMode.addEventListener('change', updateConditionalRows);

const openSettings = (target) => {
  editingTarget = target; const display = target.display || {}; const audio = target.audio || {}; const waiting = target.waiting || {};
  elements.settingsTitle.textContent = `تنظیمات «${target.name}»`; elements.settingsPath.value = target.path || ''; elements.settingsActive.checked = Boolean(target.active); elements.settingsActive.disabled = Boolean(target.active);
  opacity.input.value = display.opacity ?? 1; scale.input.value = display.scale ?? 1.045; feather.input.value = display.feather ?? 0.055; opacity.update(); scale.update(); feather.update();
  elements.fadeEnabled.checked = Boolean(display.fadeEnabled); elements.fadeDuration.value = display.fadeDuration ?? 0.8; updateFadeDuration();
  elements.audioSource.value = audio.source || 'video'; elements.audioBehavior.value = audio.behavior || 'restart'; elements.audioVolume.value = audio.volume ?? 1; updateAudioVolume();
  elements.customAudio.value = ''; elements.removeCustomAudio.checked = false; elements.customAudioCurrent.textContent = audio.customUrl ? 'فایل فعلی ذخیره شده است' : 'فایلی ذخیره نشده';
  elements.waitingMode.value = waiting.mode || 'none'; elements.waitingVolume.value = waiting.volume ?? 0.7; updateWaitingVolume();
  elements.waitingAudio.value = ''; elements.removeWaitingAudio.checked = false; elements.waitingAudioCurrent.textContent = waiting.customUrl ? 'فایل فعلی ذخیره شده است' : 'فایلی ذخیره نشده';
  updateConditionalRows(); elements.settingsDialog.showModal();
};
elements.settingsClose.addEventListener('click', () => elements.settingsDialog.close()); closeOnBackdrop(elements.settingsDialog);
elements.settingsForm.addEventListener('submit', async (event) => {
  event.preventDefault(); if (!editingTarget) return;
  const form = new FormData();
  form.append('path', elements.settingsPath.value); form.append('opacity', opacity.input.value); form.append('scale', scale.input.value); form.append('feather', feather.input.value);
  form.append('fadeEnabled', String(elements.fadeEnabled.checked)); form.append('fadeDuration', elements.fadeDuration.value);
  form.append('audioSource', elements.audioSource.value); form.append('audioBehavior', elements.audioBehavior.value); form.append('audioVolume', elements.audioVolume.value);
  form.append('waitingMode', elements.waitingMode.value); form.append('waitingVolume', elements.waitingVolume.value);
  form.append('removeCustomAudio', String(elements.removeCustomAudio.checked)); form.append('removeWaitingAudio', String(elements.removeWaitingAudio.checked));
  if (elements.customAudio.files[0]) form.append('customAudio', elements.customAudio.files[0]); if (elements.waitingAudio.files[0]) form.append('waitingAudio', elements.waitingAudio.files[0]);
  try {
    await request(`/api/targets/${editingTarget.id}/settings`, { method: 'POST', body: form });
    if (elements.settingsActive.checked && !editingTarget.active) await request(`/api/targets/${editingTarget.id}/activate`, { method: 'PUT' });
    elements.settingsDialog.close(); showToast('همه تنظیمات ذخیره شد.'); await loadTargets();
  } catch (error) { showToast(error.message, true); }
});
elements.settingsDelete.addEventListener('click', async () => {
  if (!editingTarget || !window.confirm(`تارگت «${editingTarget.name}» و فایل‌هایش حذف شود؟`)) return;
  try { await request(`/api/targets/${editingTarget.id}`, { method: 'DELETE' }); elements.settingsDialog.close(); showToast('تارگت حذف شد.'); await loadTargets(); } catch (error) { showToast(error.message, true); }
});

const createTargetCard = (target) => {
  const card = document.createElement('article'); card.className = `target-card${target.active ? ' is-active' : ''}`;
  const preview = document.createElement('img'); preview.src = target.imageUrl; preview.alt = target.name;
  const info = document.createElement('div'); info.className = 'target-info'; const title = document.createElement('strong'); title.textContent = target.name;
  const meta = document.createElement('small'); meta.textContent = `${target.path ? `/ar/${target.path}` : 'Path تنظیم نشده'} · ${new Date(target.createdAt).toLocaleDateString('fa-IR')}`; info.append(title, meta);
  if (target.active) { const badge = document.createElement('em'); badge.textContent = 'فعال'; info.append(badge); }
  const actions = document.createElement('div'); actions.className = 'target-actions';
  const qr = document.createElement('button'); qr.type = 'button'; qr.textContent = 'QR'; qr.disabled = !target.path; qr.addEventListener('click', () => showQr(target));
  const settings = document.createElement('button'); settings.type = 'button'; settings.textContent = 'تنظیمات'; settings.addEventListener('click', () => openSettings(target)); actions.append(qr, settings);
  card.append(preview, info, actions); return card;
};
async function loadTargets() {
  try { targets = await request('/api/targets/'); elements.list.replaceChildren(...targets.map(createTargetCard)); elements.empty.hidden = targets.length > 0; elements.count.textContent = `${targets.length.toLocaleString('fa-IR')} تارگت ذخیره شده`; }
  catch (error) { showToast(error.message, true); }
}

const openGeneralSettings = async () => {
  try { const settings = await request('/api/settings'); elements.generalVolume.value = settings.generalWaitingVolume ?? 0.7; updateGeneralVolume(); elements.generalAudio.value = ''; elements.removeGeneralAudio.checked = false; elements.generalAudioCurrent.textContent = settings.generalWaitingUrl ? 'فایل عمومی فعلی ذخیره شده است' : 'هنوز فایل عمومی ندارید'; elements.generalDialog.showModal(); }
  catch (error) { showToast(error.message, true); }
};
elements.generalButton.addEventListener('click', openGeneralSettings); elements.generalClose.addEventListener('click', () => elements.generalDialog.close()); closeOnBackdrop(elements.generalDialog);
elements.generalForm.addEventListener('submit', async (event) => {
  event.preventDefault(); const form = new FormData(); form.append('generalWaitingVolume', elements.generalVolume.value); form.append('removeAudio', String(elements.removeGeneralAudio.checked)); if (elements.generalAudio.files[0]) form.append('generalWaitingAudio', elements.generalAudio.files[0]);
  try { await request('/api/settings', { method: 'POST', body: form }); elements.generalDialog.close(); showToast('صدای عمومی ذخیره شد.'); } catch (error) { showToast(error.message, true); }
});

loadTargets();
