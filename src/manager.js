import './manager.css';
import QRCode from 'qrcode';

const $ = (selector) => document.querySelector(selector);
const elements = {
  authGate: $('#auth-gate'), loginForm: $('#login-form'), loginPassword: $('#login-password'), loginError: $('#login-error'), setupForm: $('#setup-form'),
  setupPassword: $('#setup-password'), setupPasswordConfirm: $('#setup-password-confirm'), setupError: $('#setup-error'), skipPassword: $('#skip-password'), app: $('#manager-app'), bottomNav: $('#bottom-nav'),
  reminder: $('#security-reminder'), openSecurity: $('#open-security-settings'), logout: $('#logout-button'), themeToggle: $('#theme-toggle'),
  form: $('#target-form'), name: $('#target-name'), path: $('#target-path'), image: $('#image-input'), video: $('#video-input'), webm: $('#webm-input'), mov: $('#mov-input'),
  imagePreview: $('#image-preview'), videoPreview: $('#video-preview'), webmPreview: $('#webm-preview'), movPreview: $('#mov-preview'), videoZone: $('#video-zone'),
  webmZone: $('#webm-zone'), movZone: $('#mov-zone'), chromaField: $('#chroma-field'), chromaKey: $('#chroma-key'), chromaValue: $('#chroma-value'),
  build: $('#build-button'), progress: $('#progress-panel'), progressLabel: $('#progress-label'), progressValue: $('#progress-value'), progressBar: $('#progress-bar'),
  list: $('#target-list'), sentinel: $('#list-sentinel'), empty: $('#empty-state'), count: $('#target-count'), tabCount: $('#cards-tab-count'), search: $('#target-search'), toast: $('#toast'),
  qrDialog: $('#qr-dialog'), qrCanvas: $('#qr-canvas'), qrTitle: $('#qr-title'), qrUrl: $('#qr-url'), qrClose: $('#qr-close'), qrDownload: $('#qr-download'), qrOpen: $('#qr-open'),
  dialog: $('#settings-dialog'), dialogForm: $('#settings-form'), dialogTitle: $('#settings-title'), dialogClose: $('#settings-close'), dialogName: $('#settings-name'),
  dialogPath: $('#settings-path'), dialogActive: $('#settings-active'), dialogDelete: $('#settings-delete'),
  passwordEnabled: $('#card-password-enabled'), userCanSetPassword: $('#user-can-set-password'), cardPassword: $('#card-password'), removeCardPassword: $('#remove-card-password'), displayControls: $('#display-controls'),
  fadeEnabled: $('#fade-enabled'), fadeDuration: $('#fade-duration'), fadeOutput: $('#fade-duration-output'), audioSource: $('#audio-source'), audioBehavior: $('#audio-behavior'),
  audioVolume: $('#audio-volume'), audioVolumeOutput: $('#audio-volume-output'), customAudioRow: $('#custom-audio-row'), customAudio: $('#custom-audio'),
  customAudioCurrent: $('#custom-audio-current'), removeCustomAudio: $('#remove-custom-audio'), waitingMode: $('#waiting-mode'), waitingVolume: $('#waiting-volume'),
  waitingVolumeOutput: $('#waiting-volume-output'), waitingAudioRow: $('#waiting-audio-row'), waitingAudio: $('#waiting-audio'), waitingAudioCurrent: $('#waiting-audio-current'),
  removeWaitingAudio: $('#remove-waiting-audio'), siteForm: $('#site-settings-form'), appName: $('#site-app-name'), defaultTheme: $('#site-default-theme'), siteLogo: $('#site-logo'),
  logoCurrent: $('#site-logo-current'), removeLogo: $('#remove-site-logo'), announcementEnabled: $('#announcement-enabled'), announcementTitle: $('#announcement-title'),
  announcementMessage: $('#announcement-message'), maintenanceEnabled: $('#maintenance-enabled'), maintenanceTitle: $('#maintenance-title'), maintenanceMessage: $('#maintenance-message'),
  generalAudio: $('#general-audio'), generalAudioCurrent: $('#general-audio-current'), removeGeneralAudio: $('#remove-general-audio'), generalVolume: $('#general-volume'),
  generalVolumeOutput: $('#general-volume-output'), newAdminPassword: $('#new-admin-password'), newAdminPasswordConfirm: $('#new-admin-password-confirm'), saveAdminPassword: $('#save-admin-password'), restoreFile: $('#restore-file'),
  adminPath: $('#admin-path'), showManagerLink: $('#show-manager-link'),
  restoreBackup: $('#restore-backup'), downloadBackup: $('#download-backup'), themeColor: $('meta[name="theme-color"]'),
  managerAppName: $('#manager-app-name'), managerAppLogo: $('#manager-app-logo'), managerLogoFallback: $('#manager-logo-fallback'),
  createDialog: $('#create-target-dialog'), createOpen: $('#create-target-button'), createClose: $('#create-target-close'),
};

let csrf = '';
let targets = [];
let filteredTargets = [];
let renderedCount = 0;
let editingTarget = null;
let currentQrUrl = '';
let settings = {};
let toastTimer;
const pageSize = 12;

const showToast = (message, error = false) => {
  clearTimeout(toastTimer);
  const openDialog = document.querySelector('dialog[open]');
  (openDialog || document.body).append(elements.toast);
  elements.toast.textContent = message;
  elements.toast.className = `toast is-visible${error ? ' is-error' : ''}`;
  toastTimer = setTimeout(() => { elements.toast.className = 'toast'; }, 3500);
};
const request = async (url, options = {}) => {
  const headers = new Headers(options.headers || {});
  if (options.method && !['GET', 'HEAD'].includes(options.method.toUpperCase()) && csrf) headers.set('X-CSRF-Token', csrf);
  const response = await fetch(url, { credentials: 'same-origin', ...options, headers });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) showAuth({ configured: true, authenticated: false });
    throw new Error(body.error || 'خطای سرور');
  }
  if (body.csrf) csrf = body.csrf;
  return body;
};
const confirmAction = (message) => window.confirm(message);
const closeOnBackdrop = (dialog) => dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
const applyTheme = (theme, remember = true) => {
  const resolved = theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : theme;
  document.documentElement.dataset.theme = resolved;
  elements.themeColor.content = resolved === 'light' ? '#f2f4fb' : '#05060b';
  if (remember) localStorage.setItem('ar-manager-theme', resolved);
};
elements.themeToggle.addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));

const showAuth = (status) => {
  elements.app.hidden = true;
  elements.bottomNav.hidden = true;
  elements.createOpen.hidden = true;
  elements.authGate.hidden = false;
  elements.loginForm.hidden = !(status.configured && !status.authenticated);
  elements.setupForm.hidden = status.configured || status.authenticated || status.setupSkipped;
};
const showManager = (status) => {
  elements.authGate.hidden = true;
  elements.app.hidden = false;
  elements.bottomNav.hidden = false;
  elements.createOpen.hidden = false;
  elements.reminder.hidden = status.configured;
};
elements.loginForm.addEventListener('submit', async (event) => {
  event.preventDefault(); elements.loginError.hidden = true;
  try { await request('/api/admin/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: elements.loginPassword.value }) }); await initializeManager({ configured: true, authenticated: true }); }
  catch (error) { elements.loginError.textContent = error.message; elements.loginError.hidden = false; }
});
elements.setupForm.addEventListener('submit', async (event) => {
  event.preventDefault(); elements.setupError.hidden = true;
  if (elements.setupPassword.value !== elements.setupPasswordConfirm.value) { elements.setupError.textContent = 'تکرار رمز مدیریت یکسان نیست.'; elements.setupError.hidden = false; return; }
  if (!confirmAction('رمز مدیریت تنظیم شود؟ بعد از این برای ورود به پنل به آن نیاز دارید.')) return;
  try { await request('/api/admin/auth/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: elements.setupPassword.value, passwordConfirm: elements.setupPasswordConfirm.value }) }); await initializeManager({ configured: true, authenticated: true }); }
  catch (error) { elements.setupError.textContent = error.message; elements.setupError.hidden = false; }
});
elements.skipPassword.addEventListener('click', async () => {
  if (!confirmAction('بدون رمز ادامه می‌دهید؟ پنل تا زمان تعیین رمز محافظت نخواهد شد.')) return;
  try { await request('/api/admin/auth/skip', { method: 'POST' }); await initializeManager({ configured: false, authenticated: true, setupSkipped: true }); }
  catch (error) { showToast(error.message, true); }
});
elements.logout.addEventListener('click', async () => {
  if (!confirmAction('از پنل مدیریت خارج شوید؟')) return;
  try { await request('/api/admin/auth/logout', { method: 'POST' }); location.reload(); } catch (error) { showToast(error.message, true); }
});

const setProgress = (value, label) => {
  const percent = Math.max(0, Math.min(100, Math.round(value)));
  elements.progress.classList.add('is-visible');
  elements.progressLabel.textContent = label;
  elements.progressValue.textContent = `${percent.toLocaleString('en-US')}%`;
  elements.progressBar.style.width = `${percent}%`;
};
const previewFile = (input, preview) => {
  const file = input.files[0]; if (!file) return;
  if (preview.dataset.url) URL.revokeObjectURL(preview.dataset.url);
  preview.dataset.url = URL.createObjectURL(file); preview.src = preview.dataset.url; preview.parentElement.classList.add('has-preview');
  if (preview instanceof HTMLVideoElement) preview.play().catch(() => undefined);
};
[[elements.image, elements.imagePreview], [elements.video, elements.videoPreview], [elements.webm, elements.webmPreview], [elements.mov, elements.movPreview]].forEach(([input, preview]) => input.addEventListener('change', () => previewFile(input, preview)));
elements.chromaKey.addEventListener('input', () => { elements.chromaValue.textContent = elements.chromaKey.value; });
const selectedVideoMode = () => elements.form.elements.videoMode.value;
const updateVideoMode = () => {
  const alpha = selectedVideoMode() === 'alpha';
  elements.videoZone.hidden = alpha; elements.webmZone.hidden = !alpha; elements.movZone.hidden = !alpha; elements.chromaField.hidden = selectedVideoMode() !== 'chroma';
  elements.video.required = !alpha; elements.webm.required = alpha; elements.mov.required = alpha;
};
elements.form.querySelectorAll('[name="videoMode"]').forEach((input) => input.addEventListener('change', updateVideoMode));
elements.createOpen.addEventListener('click', () => elements.createDialog.showModal());
elements.createClose.addEventListener('click', () => elements.createDialog.close());
closeOnBackdrop(elements.createDialog);
const imageFromFile = async (file) => { const image = new Image(); const url = URL.createObjectURL(file); image.src = url; await image.decode(); URL.revokeObjectURL(url); return image; };
const compileMind = async (file) => {
  setProgress(2, 'در حال بارگذاری موتور رهگیری…');
  const [{ Compiler }, image] = await Promise.all([import('mind-ar/dist/mindar-image.prod.js'), imageFromFile(file)]);
  const compiler = new Compiler(); await compiler.compileImageTargets([image], (progress) => setProgress(progress * 0.88, 'استخراج نقاط قابل رهگیری…'));
  setProgress(90, 'ساخت فایل Mind…'); return { blob: new Blob([compiler.exportData()], { type: 'application/octet-stream' }), ratio: image.height / image.width };
};
elements.form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const image = elements.image.files[0]; const video = elements.video.files[0]; const videoMode = selectedVideoMode(); const videoWebm = elements.webm.files[0]; const videoMov = elements.mov.files[0];
  if (!image || (videoMode !== 'alpha' && !video) || (videoMode === 'alpha' && (!videoWebm || !videoMov))) return showToast('فایل‌های لازم را کامل انتخاب کنید.', true);
  if (!confirmAction(`کارت «${elements.name.value.trim()}» ساخته و ذخیره شود؟`)) return;
  elements.build.disabled = true;
  try {
    const compiled = await compileMind(image); setProgress(94, 'در حال ذخیره فایل‌ها…');
    const form = new FormData(); form.append('name', elements.name.value.trim()); form.append('path', elements.path.value.trim().toLowerCase()); form.append('videoMode', videoMode); form.append('chromaKey', elements.chromaKey.value); form.append('ratio', String(compiled.ratio)); form.append('image', image); form.append('mind', compiled.blob, 'target.mind');
    if (video) form.append('video', video); if (videoWebm) form.append('videoWebm', videoWebm); if (videoMov) form.append('videoMov', videoMov);
    await request('/api/targets', { method: 'POST', body: form }); setProgress(100, 'کارت ساخته شد'); showToast('کارت جدید ساخته شد.'); elements.form.reset();
    [elements.imagePreview, elements.videoPreview, elements.webmPreview, elements.movPreview].forEach((preview) => preview.parentElement.classList.remove('has-preview'));
    updateVideoMode(); elements.createDialog.close(); await loadTargets();
  } catch (error) { showToast(error.message, true); setProgress(0, 'ساخت ناموفق بود.'); } finally { elements.build.disabled = false; }
});

const slider = (label, id, min, max, step, formatter) => {
  const wrapper = document.createElement('label'); wrapper.className = 'range-control';
  const title = document.createElement('span'); title.textContent = label; const output = document.createElement('output'); const input = document.createElement('input');
  Object.assign(input, { id, name: id, type: 'range', min, max, step }); const update = () => { output.textContent = formatter(Number(input.value)); };
  input.addEventListener('input', update); wrapper.append(title, output, input); return { wrapper, input, update };
};
const opacity = slider('شفافیت ویدئو', 'opacity', 0.1, 1, 0.05, (value) => `${Math.round(value * 100)}٪`);
const scale = slider('اندازه ویدئو', 'scale', 0.8, 1.35, 0.01, (value) => `${value.toFixed(2)}×`);
const feather = slider('محو شدن حاشیه', 'feather', 0, 0.2, 0.005, (value) => `${Math.round(value * 100)}٪`);
elements.displayControls.append(opacity.wrapper, scale.wrapper, feather.wrapper);
const bindRange = (input, output, formatter) => { const update = () => { output.textContent = formatter(Number(input.value)); }; input.addEventListener('input', update); update(); return update; };
const updateAudioVolume = bindRange(elements.audioVolume, elements.audioVolumeOutput, (v) => `${Math.round(v * 100)}٪`);
const updateWaitingVolume = bindRange(elements.waitingVolume, elements.waitingVolumeOutput, (v) => `${Math.round(v * 100)}٪`);
const updateGeneralVolume = bindRange(elements.generalVolume, elements.generalVolumeOutput, (v) => `${Math.round(v * 100)}٪`);
const updateFade = bindRange(elements.fadeDuration, elements.fadeOutput, (v) => `${v.toFixed(1)} ثانیه`);
const updateConditionalRows = () => { elements.customAudioRow.hidden = elements.audioSource.value !== 'custom'; elements.waitingAudioRow.hidden = elements.waitingMode.value !== 'custom'; };
elements.audioSource.addEventListener('change', updateConditionalRows); elements.waitingMode.addEventListener('change', updateConditionalRows);

const shareUrl = (item) => `${location.origin}/ar?name=${encodeURIComponent(item.path)}`;
const showQr = async (item) => {
  if (!item.path) return showToast('Name لینک کامل نیست.', true);
  currentQrUrl = shareUrl(item); elements.qrTitle.textContent = `QR ${item.name}`; elements.qrUrl.textContent = currentQrUrl; elements.qrOpen.href = currentQrUrl;
  await QRCode.toCanvas(elements.qrCanvas, currentQrUrl, { width: 320, margin: 2, errorCorrectionLevel: 'H', color: { dark: '#0b0d12', light: '#ffffff' } });
  elements.qrDialog.showModal();
};
elements.qrClose.addEventListener('click', () => elements.qrDialog.close()); closeOnBackdrop(elements.qrDialog);
elements.qrDownload.addEventListener('click', () => { const link = document.createElement('a'); link.download = `ar-qr-${editingTarget?.path || 'target'}.png`; link.href = elements.qrCanvas.toDataURL('image/png'); link.click(); });
const openSettings = (item) => {
  editingTarget = item; const display = item.display || {}; const audio = item.audio || {}; const waiting = item.waiting || {};
  elements.dialogTitle.textContent = `تنظیمات «${item.name}»`; elements.dialogName.value = item.name || ''; elements.dialogPath.value = item.path || ''; elements.dialogActive.checked = Boolean(item.active); elements.dialogActive.disabled = Boolean(item.active);
  elements.passwordEnabled.checked = Boolean(item.access?.passwordEnabled); elements.userCanSetPassword.checked = Boolean(item.access?.userCanSetPassword); elements.cardPassword.value = item.access?.hasPassword ? '******' : ''; elements.removeCardPassword.hidden = !item.access?.hasPassword;
  elements.passwordEnabled.disabled = elements.userCanSetPassword.checked; elements.cardPassword.disabled = elements.userCanSetPassword.checked;
  opacity.input.value = display.opacity ?? 1; scale.input.value = display.scale ?? 1.045; feather.input.value = display.feather ?? 0.055; opacity.update(); scale.update(); feather.update();
  elements.fadeEnabled.checked = Boolean(display.fadeEnabled); elements.fadeDuration.value = display.fadeDuration ?? 0.8; updateFade(); elements.audioSource.value = audio.source || 'video'; elements.audioBehavior.value = audio.behavior || 'restart'; elements.audioVolume.value = audio.volume ?? 1; updateAudioVolume();
  elements.customAudio.value = ''; elements.removeCustomAudio.checked = false; elements.customAudioCurrent.textContent = audio.customUrl ? 'فایل فعلی ذخیره شده است' : 'فایلی ذخیره نشده';
  elements.waitingMode.value = waiting.mode || 'none'; elements.waitingVolume.value = waiting.volume ?? 0.7; updateWaitingVolume(); elements.waitingAudio.value = ''; elements.removeWaitingAudio.checked = false; elements.waitingAudioCurrent.textContent = waiting.customUrl ? 'فایل فعلی ذخیره شده است' : 'فایلی ذخیره نشده';
  updateConditionalRows(); elements.dialog.showModal();
};
elements.userCanSetPassword.addEventListener('change', () => {
  if (elements.userCanSetPassword.checked && editingTarget?.access?.hasPassword) { elements.userCanSetPassword.checked = false; return showToast('ابتدا رمز فعلی کارت را حذف کنید.', true); }
  if (elements.userCanSetPassword.checked) elements.passwordEnabled.checked = false;
  elements.passwordEnabled.disabled = elements.userCanSetPassword.checked;
  elements.cardPassword.disabled = elements.userCanSetPassword.checked;
});
elements.dialogClose.addEventListener('click', () => elements.dialog.close()); closeOnBackdrop(elements.dialog);
elements.dialogForm.addEventListener('submit', async (event) => {
  event.preventDefault(); if (!editingTarget || !confirmAction(`تغییرات کارت «${editingTarget.name}» ذخیره شود؟`)) return;
  const form = new FormData();
  [['name', elements.dialogName.value], ['path', elements.dialogPath.value], ['opacity', opacity.input.value], ['scale', scale.input.value], ['feather', feather.input.value], ['fadeEnabled', elements.fadeEnabled.checked], ['fadeDuration', elements.fadeDuration.value], ['audioSource', elements.audioSource.value], ['audioBehavior', elements.audioBehavior.value], ['audioVolume', elements.audioVolume.value], ['waitingMode', elements.waitingMode.value], ['waitingVolume', elements.waitingVolume.value], ['removeCustomAudio', elements.removeCustomAudio.checked], ['removeWaitingAudio', elements.removeWaitingAudio.checked], ['passwordEnabled', elements.passwordEnabled.checked], ['userCanSetPassword', elements.userCanSetPassword.checked], ['cardPassword', elements.cardPassword.value]].forEach(([key, value]) => form.append(key, String(value)));
  if (elements.customAudio.files[0]) form.append('customAudio', elements.customAudio.files[0]); if (elements.waitingAudio.files[0]) form.append('waitingAudio', elements.waitingAudio.files[0]);
  try { await request(`/api/targets/${editingTarget.id}/settings`, { method: 'POST', body: form }); if (elements.dialogActive.checked && !editingTarget.active) await request(`/api/targets/${editingTarget.id}/activate`, { method: 'PUT' }); elements.dialog.close(); showToast('تنظیمات ذخیره شد.'); await loadTargets(); }
  catch (error) { showToast(error.message, true); }
});
elements.dialogDelete.addEventListener('click', async () => {
  if (!editingTarget || !confirmAction(`کارت «${editingTarget.name}» و همه فایل‌های آن برای همیشه حذف شود؟`)) return;
  try { await request(`/api/targets/${editingTarget.id}`, { method: 'DELETE' }); elements.dialog.close(); showToast('کارت حذف شد.'); await loadTargets(); } catch (error) { showToast(error.message, true); }
});
elements.removeCardPassword.addEventListener('click', async () => {
  if (!editingTarget || !confirmAction(`رمز کارت «${editingTarget.name}» حذف شود؟ کارت بدون رمز در دسترس خواهد بود.`)) return;
  try {
    const updated = await request(`/api/targets/${editingTarget.id}/password`, { method: 'DELETE' });
    editingTarget = { ...editingTarget, ...updated }; elements.passwordEnabled.checked = false; elements.userCanSetPassword.checked = false; elements.cardPassword.value = ''; elements.removeCardPassword.hidden = true;
    showToast('رمز کارت با موفقیت حذف شد.'); await loadTargets();
  } catch (error) { showToast(error.message, true); }
});

const createTargetCard = (item) => {
  const card = document.createElement('article'); card.className = `target-card${item.active ? ' is-active' : ''}`;
  const preview = document.createElement('img'); preview.src = item.imageUrl; preview.alt = item.name; preview.loading = 'lazy'; preview.decoding = 'async';
  const info = document.createElement('div'); info.className = 'target-info'; const title = document.createElement('strong'); title.textContent = item.name;
  const meta = document.createElement('small'); meta.textContent = `${item.path ? `?name=${item.path}` : 'Name تنظیم نشده'} · ${new Date(item.createdAt).toLocaleDateString('en-CA')}`;
  const views = document.createElement('span'); views.className = 'view-count'; views.textContent = `${Number(item.views || 0).toLocaleString('en-US')} بازدید واقعی`; info.append(title, meta, views);
  if (item.access?.passwordEnabled) { const lock = document.createElement('span'); lock.className = 'password-lock'; lock.textContent = '🔒'; lock.title = 'کارت رمزدار'; info.append(lock); }
  if (item.active) { const badge = document.createElement('em'); badge.textContent = 'پیش‌فرض'; info.append(badge); }
  const actions = document.createElement('div'); actions.className = 'target-actions';
  const qr = document.createElement('button'); qr.type = 'button'; qr.textContent = 'QR'; qr.disabled = !item.path; qr.addEventListener('click', () => { editingTarget = item; showQr(item); });
  const configure = document.createElement('button'); configure.type = 'button'; configure.textContent = 'تنظیمات'; configure.addEventListener('click', () => openSettings(item)); actions.append(qr, configure); card.append(preview, info, actions); return card;
};
const renderNextPage = () => {
  const slice = filteredTargets.slice(renderedCount, renderedCount + pageSize); elements.list.append(...slice.map(createTargetCard)); renderedCount += slice.length; elements.sentinel.hidden = renderedCount >= filteredTargets.length;
};
const applySearch = () => {
  const term = elements.search.value.trim().toLocaleLowerCase('fa'); filteredTargets = targets.filter((item) => `${item.name} ${item.path}`.toLocaleLowerCase('fa').includes(term)); renderedCount = 0; elements.list.replaceChildren(); renderNextPage(); elements.empty.hidden = filteredTargets.length > 0;
};
elements.search.addEventListener('input', applySearch);
new IntersectionObserver((entries) => { if (entries[0].isIntersecting) renderNextPage(); }, { rootMargin: '400px' }).observe(elements.sentinel);
async function loadTargets() {
  try { targets = await request('/api/targets'); elements.count.textContent = `${targets.length.toLocaleString('en-US')} کارت ذخیره شده`; elements.tabCount.textContent = targets.length.toLocaleString('en-US'); applySearch(); }
  catch (error) { showToast(error.message, true); }
}

const fillSettings = (config) => {
  settings = config; elements.appName.value = config.appName || 'AR Studio'; elements.defaultTheme.value = config.defaultTheme || 'system'; elements.logoCurrent.textContent = config.logoUrl ? 'لوگوی فعلی ذخیره شده' : 'لوگویی ذخیره نشده'; elements.removeLogo.checked = false; elements.siteLogo.value = '';
  elements.managerAppName.textContent = config.appName || 'AR Studio';
  if (config.logoUrl) { elements.managerAppLogo.src = config.logoUrl; elements.managerAppLogo.hidden = false; elements.managerLogoFallback.hidden = true; }
  else { elements.managerAppLogo.hidden = true; elements.managerLogoFallback.hidden = false; }
  elements.announcementEnabled.checked = Boolean(config.announcement?.enabled); elements.announcementTitle.value = config.announcement?.title || ''; elements.announcementMessage.value = config.announcement?.message || '';
  elements.maintenanceEnabled.checked = Boolean(config.maintenance?.enabled); elements.maintenanceTitle.value = config.maintenance?.title || ''; elements.maintenanceMessage.value = config.maintenance?.message || '';
  elements.adminPath.value = config.adminPath || 'manager'; elements.showManagerLink.checked = Boolean(config.showManagerLink);
  elements.generalAudioCurrent.textContent = config.generalWaitingUrl ? 'فایل عمومی فعلی ذخیره شده' : 'فایلی ذخیره نشده'; elements.removeGeneralAudio.checked = false; elements.generalAudio.value = ''; elements.generalVolume.value = config.generalWaitingVolume ?? 0.7; updateGeneralVolume();
};
elements.siteForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const warning = elements.maintenanceEnabled.checked ? 'با ذخیره، صفحه مشتری وارد حالت «در دست تعمیر» می‌شود. ادامه می‌دهید؟' : 'تنظیمات عمومی سایت ذخیره شود؟';
  if (!confirmAction(warning)) return;
  const adminPath = elements.adminPath.value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{2,63}$/.test(adminPath)) return showToast('آدرس پنل معتبر نیست.', true);
  const form = new FormData(); [['appName', elements.appName.value], ['defaultTheme', elements.defaultTheme.value], ['adminPath', adminPath], ['showManagerLink', elements.showManagerLink.checked], ['removeLogo', elements.removeLogo.checked], ['announcementEnabled', elements.announcementEnabled.checked], ['announcementTitle', elements.announcementTitle.value], ['announcementMessage', elements.announcementMessage.value], ['maintenanceEnabled', elements.maintenanceEnabled.checked], ['maintenanceTitle', elements.maintenanceTitle.value], ['maintenanceMessage', elements.maintenanceMessage.value], ['generalWaitingVolume', elements.generalVolume.value], ['removeAudio', elements.removeGeneralAudio.checked]].forEach(([key, value]) => form.append(key, String(value)));
  if (elements.siteLogo.files[0]) form.append('logo', elements.siteLogo.files[0]); if (elements.generalAudio.files[0]) form.append('generalWaitingAudio', elements.generalAudio.files[0]);
  try { const saved = await request('/api/settings', { method: 'POST', body: form }); fillSettings(saved); history.replaceState(null, '', `/${saved.adminPath}`); showToast('تنظیمات سایت ذخیره شد. آدرس پنل به‌روز شد.'); } catch (error) { showToast(error.message, true); }
});
elements.saveAdminPassword.addEventListener('click', async () => {
  const password = elements.newAdminPassword.value; const passwordConfirm = elements.newAdminPasswordConfirm.value; if (password.length < 10) return showToast('رمز باید حداقل 10 کاراکتر باشد.', true);
  if (password !== passwordConfirm) return showToast('تکرار رمز مدیریت یکسان نیست.', true);
  if (!confirmAction('رمز مدیریت تنظیم یا تغییر داده شود؟')) return;
  try { await request('/api/admin/auth/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password, passwordConfirm }) }); elements.newAdminPassword.value = ''; elements.newAdminPasswordConfirm.value = ''; elements.reminder.hidden = true; showToast('رمز مدیریت ذخیره شد.'); }
  catch (error) { showToast(error.message, true); }
});
elements.openSecurity.addEventListener('click', () => { switchTab('site'); $('#security-settings').scrollIntoView({ behavior: 'smooth' }); });
elements.restoreBackup.addEventListener('click', async () => {
  const file = elements.restoreFile.files[0]; if (!file) return showToast('ابتدا فایل Backup را انتخاب کنید.', true);
  if (!confirmAction('Restore تمام داده‌های فعلی را با Backup جایگزین می‌کند. ادامه می‌دهید؟')) return;
  const form = new FormData(); form.append('backup', file);
  try { await request('/api/admin/restore', { method: 'POST', body: form }); alert('Restore انجام شد. برای امنیت دوباره وارد شوید.'); location.reload(); } catch (error) { showToast(error.message, true); }
});
elements.downloadBackup.addEventListener('click', (event) => { if (!confirmAction('یک Backup کامل از تنظیمات و فایل‌ها دانلود شود؟')) event.preventDefault(); });
const switchTab = (name) => {
  document.querySelectorAll('[data-tab-panel]').forEach((panel) => { panel.hidden = panel.dataset.tabPanel !== name; panel.classList.toggle('is-active', panel.dataset.tabPanel === name); });
  document.querySelectorAll('[data-tab]').forEach((button) => button.classList.toggle('is-active', button.dataset.tab === name));
  scrollTo({ top: 0, behavior: 'smooth' });
};
elements.bottomNav.querySelectorAll('[data-tab]').forEach((button) => button.addEventListener('click', () => switchTab(button.dataset.tab)));

const initializeManager = async (status) => {
  showManager(status); const [loadedTargets, loadedSettings] = await Promise.all([request('/api/targets'), request('/api/settings')]); targets = loadedTargets; fillSettings(loadedSettings);
  elements.count.textContent = `${targets.length.toLocaleString('en-US')} کارت ذخیره شده`; elements.tabCount.textContent = targets.length.toLocaleString('en-US'); applySearch();
};
const bootstrap = async () => {
  applyTheme(localStorage.getItem('ar-manager-theme') || 'dark', false); updateVideoMode();
  try {
    const status = await request('/api/admin/auth/status'); csrf = status.csrf || '';
    if (!status.authenticated) return showAuth(status);
    if (!status.configured && !status.setupSkipped) return showAuth(status);
    await initializeManager(status);
  } catch (error) { showToast(error.message, true); showAuth({ configured: true, authenticated: false }); }
};
bootstrap();
