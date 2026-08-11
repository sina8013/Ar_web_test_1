import './manager.css';

const $ = (selector) => document.querySelector(selector);
const elements = {
  form: $('#target-form'), name: $('#target-name'), image: $('#image-input'), video: $('#video-input'),
  imagePreview: $('#image-preview'), videoPreview: $('#video-preview'), build: $('#build-button'),
  progress: $('#progress-panel'), progressLabel: $('#progress-label'), progressValue: $('#progress-value'),
  progressBar: $('#progress-bar'), list: $('#target-list'), empty: $('#empty-state'), count: $('#target-count'), toast: $('#toast'),
};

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
  if (!image || !video) return showToast('عکس و ویدئو را انتخاب کن.', true);
  elements.build.disabled = true;
  try {
    const compiled = await compileMind(image);
    setProgress(94, 'در حال ذخیره عکس، ویدئو و Mind…');
    const form = new FormData();
    form.append('name', elements.name.value.trim());
    form.append('ratio', String(compiled.ratio));
    form.append('image', image);
    form.append('video', video);
    form.append('mind', compiled.blob, 'target.mind');
    await request('/api/targets/', { method: 'POST', body: form });
    setProgress(100, 'تارگت با موفقیت ساخته شد');
    showToast('تارگت جدید ساخته و فعال شد.');
    elements.form.reset();
    [elements.imagePreview, elements.videoPreview].forEach((preview) => preview.parentElement.classList.remove('has-preview'));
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
  meta.textContent = `${new Date(target.createdAt).toLocaleDateString('fa-IR')} · نسبت ${target.ratio.toFixed(2)}`;
  info.append(title, meta);
  if (target.active) { const badge = document.createElement('em'); badge.textContent = 'فعال'; info.append(badge); }
  const actions = document.createElement('div');
  actions.className = 'target-actions';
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
  card.append(preview, info, actions);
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
