# Image Target Video AR

وب‌اپ واقعیت افزوده برای تشخیص `portrait.jpg` و پخش خودکار ویدئو روی همان تصویر.

صفحه مدیریت در `/manager.html` امکان آپلود عکس و ویدئو، ساخت خودکار `.mind`، فعال‌کردن و حذف تارگت‌ها را فراهم می‌کند. فایل‌های ساخته‌شده در `public/managed-targets` و مشخصات آن‌ها در `data/targets.json` ذخیره می‌شوند.

## اجرا

```bash
npm install
npm run dev
```

برای دوربین موبایل، مرورگرها HTTPS می‌خواهند:

```bash
npm run dev:https
```

سپس آدرس شبکه‌ای چاپ‌شده در ترمینال را روی گوشی باز کنید، گواهی محلی را تأیید کنید، «شروع تجربه» را بزنید و دوربین را به سمت `public/assets/targets/portrait.jpg` بگیرید.

## دستورات

- `npm run build`: ساخت نسخه production
- `npm test`: تست‌های واحد
- `npm run test:e2e`: تست مرورگری

## نصب روی سرور و PM2

روی Ubuntu/Debian بعد از clone کردن مخزن اجرا کنید:

```bash
chmod +x scripts/setup.sh scripts/pm2-run.sh
./scripts/setup.sh
./scripts/pm2-run.sh
```

سرور production روی `0.0.0.0:3000` اجرا می‌شود. فایل‌های آپلودی Manager در پوشه‌ی git-ignore شده‌ی `storage/` باقی می‌مانند و با deploy بعدی پاک نمی‌شوند. برای فعال‌شدن دوربین موبایل، دامنه حتماً باید HTTPS باشد؛ نمونه کانفیگ reverse proxy در `deploy/nginx.conf.example` قرار دارد.

بعد از اطمینان از اجرا، برای راه‌اندازی PM2 پس از reboot نیز یک‌بار دستورات زیر را اجرا کنید و دستور sudo چاپ‌شده توسط PM2 را انجام دهید:

```bash
pm2 startup
pm2 save
```

دستورات نگهداری:

```bash
pm2 status image-target-ar
pm2 logs image-target-ar
pm2 restart image-target-ar
curl http://127.0.0.1:3000/health
```

ویدئوی فعال `public/assets/videos/target-video.mp4` است و از فایل `targetVideo/download.mp4` کپی شده. نسبت این ویدئو تقریباً دقیقاً با تصویر هدف برابر است، بنابراین بدون کشیدگی یا crop نمایش داده می‌شود. اگر تصویر هدف عوض شود باید فایل `.mind` نیز دوباره کامپایل شود و نسبت `TARGET_RATIO` در `src/ar/experience.js` به‌روزرسانی شود.
