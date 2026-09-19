# راهنمای نصب دستی پروژه روی سرور جدید

این راهنما برای Ubuntu/Debian، دامنه عمومی و کاربری با دسترسی `sudo` است. همه دستورهای Node، npm و PM2 را با **همان کاربر سرویس** اجرا کنید؛ اجرای بعضی با `root` و بعضی با کاربر دیگر، دو لیست PM2 جدا می‌سازد.

در مثال‌ها:

- مسیر پروژه: `/opt/image-target-ar`
- نام سرویس PM2: `image-target-ar`
- دامنه نمونه: `ar.example.com`؛ در تمام دستورها با دامنه خودتان جایگزین کنید.
- پورت داخلی برنامه: `3000`

## 1. انتخاب روش HTTPS

روش پیشنهادی: Nginx روی پورت `443` گواهی HTTPS را مدیریت کند و برنامه روی `http://127.0.0.1:3000` اجرا شود. مراحل اصلی این راهنما همین روش هستند.

روش جایگزین: خود Node با گواهی HTTPS روی پورت `3000` اجرا شود؛ تنظیم آن در بخش 11 آمده است. این دو روش را با تنظیمات ناسازگار ترکیب نکنید: نمونه Nginx موجود در پروژه به **HTTP** داخلی متصل می‌شود، ولی فایل PM2 فعلی پروژه برای **HTTPS مستقیم** تنظیم شده است.

## 2. نصب پیش‌نیازها

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git tar nginx certbot python3-certbot-nginx
```

برای این پروژه Node.js 22 نصب کنید؛ این همان نسخه‌ای است که اسکریپت setup پروژه نصب می‌کند. اگر Node مناسب نصب است، این مرحله را رد کنید. روی سرور مشترک، قبل از تغییر نسخه Node اثر آن روی سرویس‌های دیگر را بررسی کنید.

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/ar-nodesource-setup.sh
# محتوای اسکریپت دانلودشده را قبل از اجرای sudo بررسی کنید.
less /tmp/ar-nodesource-setup.sh
sudo -E bash /tmp/ar-nodesource-setup.sh
sudo apt-get install -y nodejs
node --version
npm --version
sudo npm install -g pm2
pm2 --version
```

`ffmpeg` برای اجرای فعلی برنامه ضروری نیست. تبدیل عکس به Mind در مرورگر پنل انجام می‌شود؛ ابزار `tar` برای بکاپ و Restore لازم است.

## 3. دریافت سورس

```bash
sudo mkdir -p /opt/image-target-ar
sudo chown "$(id -un):$(id -gn)" /opt/image-target-ar
git clone YOUR_GIT_REPOSITORY_URL /opt/image-target-ar
cd /opt/image-target-ar
```

`YOUR_GIT_REPOSITORY_URL` را با آدرس مخزن جایگزین کنید. مسیر مقصد باید خالی باشد. اگر سورس را با SFTP منتقل می‌کنید، فایل‌های مخفی، `package-lock.json`، پوشه‌های `server`، `src`، `public` و `data` را هم انتقال دهید؛ انتقال فقط `dist` کافی نیست.

## 4. نصب پکیج‌ها و Build

```bash
cd /opt/image-target-ar
npm ci --ignore-scripts
npm test
npm run build
mkdir -p storage/managed-targets storage/managed-collections storage/general backups logs
```

برای Build به devDependencies نیاز دارید؛ قبل از Build از `npm ci --omit=dev` استفاده نکنید. گزینه `--ignore-scripts` مطابق setup پروژه است و از اجرای اسکریپت نصب پکیج‌ها جلوگیری می‌کند.

سرور production را با `server.js` اجرا کنید؛ `npm run dev` و `npm run preview` برای انتشار عمومی مناسب نیستند و API توسعه، احراز هویت واقعی production را اجرا نمی‌کند.

## 5. دیتای جدید یا انتقال دیتای قبلی

برای نصب کاملاً جدید نیازی به ساخت دستی فایل‌های JSON نیست؛ `server.js` در اولین اجرا فایل‌های اولیه و رسانه‌های نمونه را آماده می‌کند.

برای انتقال کاربران، کارت‌ها، کالکشن‌ها، تنظیمات، رمزها و شمارنده‌ها، **کل پوشه `storage/` سرور قبلی** را قبل از اولین اجرای سرور جدید منتقل کنید. این پوشه در Git نیست.

محتویات مهم:

| مسیر داخل storage | محتوا |
| --- | --- |
| `targets.json` | کارت‌ها و تنظیماتشان |
| `collections.json` | کالکشن‌ها و ترتیب تارگت‌ها |
| `settings.json` | تنظیمات سایت و مسیر پنل |
| `auth.json` | هش رمز مدیریت و کلید نشست‌ها |
| `analytics.json` | آمار بازدید |
| `managed-targets/` | عکس، Mind، ویدئو و صدای کارت‌ها |
| `managed-collections/` | کاور، Mind و صدای کالکشن‌ها |
| `general/` | لوگو و صدای عمومی |

برای بکاپ سازگار، برنامه قدیمی را موقتاً متوقف کنید و با همان کاربر PM2 آن اجرا کنید:

```bash
cd /opt/image-target-ar
mkdir -p backups
pm2 stop image-target-ar
tar -czf "backups/storage-$(date +%Y%m%d-%H%M%S).tar.gz" -C storage .
pm2 start image-target-ar
```

اگر `tar` خطا داد، ابتدا برنامه قدیمی را دوباره روشن کنید و خطا را بررسی کنید. آرشیو را امن به سرور جدید انتقال دهید. آرشیو storage شامل اطلاعات امنیتی است؛ آن را داخل `public/` یا `dist/` قرار ندهید و بکاپ ناشناس Restore نکنید.

روی مقصد، در حالی که برنامه خاموش است:

```bash
cd /opt/image-target-ar
# فقط اگر storage مقصد از قبل وجود دارد: به‌جای حذف، آن را نگه دارید.
mv storage "storage-before-import-$(date +%Y%m%d-%H%M%S)"
mkdir storage
# نام و مسیر واقعی آرشیو انتقال‌داده‌شده را وارد کنید.
tar -xzf /path/to/storage-backup.tar.gz -C storage
chmod -R go-rwx storage backups
```

اگر سرور قدیمی در development اجرا شده بود، داده‌های آن در `data/` و رسانه‌ها در `public/managed-targets`، `public/managed-collections` و `public/general-media` هستند؛ این ساختار با storage تولید یکسان نیست و باید جداگانه به ساختار بالا منتقل شود.

## 6. تنظیم PM2 برای Nginx

```bash
cd /opt/image-target-ar
nano ecosystem.config.cjs
```

در بخش `env`، تنظیمات را به این شکل قرار دهید؛ **هر دو خط `SSL_KEY_PATH` و `SSL_CERT_PATH` فعلی را حذف کنید**:

```js
env: {
  NODE_ENV: 'production',
  HOST: '127.0.0.1',
  PORT: 3000,
  STORAGE_DIR: './storage',
},
```

بقیه تنظیمات فایل، از جمله نام سرویس، `cwd`، لاگ‌ها و `autorestart` را نگه دارید. مسیرهای `/root/cert/...` مربوط به نصب قبلی هستند و لزوماً روی سرور جدید وجود ندارند.

سرور فایل `.env` را خودکار بارگذاری نمی‌کند؛ متغیرها باید از PM2 یا محیط فرایند وارد شوند. برای روش HTTP داخلی، متغیرهای SSL نباید در محیط کاربر هم مقدار داشته باشند:

```bash
unset SSL_KEY_PATH SSL_CERT_PATH
pm2 start ecosystem.config.cjs
pm2 status image-target-ar
curl --fail http://127.0.0.1:3000/health
```

انتظار: سرویس `online` و JSON با `ok: true`. مسیر سلامت `/health` است، نه `/api/health`.

اگر قبلاً همین فرایند PM2 با SSL اجرا شده، حذف خطوط از فایل ممکن است متغیرهای قدیمی را از فرایند پاک نکند. فقط در این حالت، فرایند همین برنامه را بازسازی کنید؛ سرویس‌های دیگر را حذف نکنید:

```bash
pm2 delete image-target-ar
unset SSL_KEY_PATH SSL_CERT_PATH
pm2 start ecosystem.config.cjs
```

این دستور کارت‌ها یا storage را حذف نمی‌کند، ولی برنامه را کوتاه‌مدت متوقف می‌کند.

## 7. تنظیم دامنه، Nginx و SSL

رکورد `A` دامنه را به IP سرور جدید بدهید. اگر رکورد `AAAA` دارید، باید به IPv6 درست همین سرور اشاره کند. برای صدور گواهی، دامنه و پورت `80` باید از اینترنت قابل دسترسی باشند.

ابتدا کانفیگ HTTP بدون اشاره به گواهی بسازید؛ کانفیگ HTTPS نمونه پروژه را قبل از وجود گواهی فعال نکنید:

```bash
sudo nano /etc/nginx/sites-available/image-target-ar
```

محتوا، با جایگزینی دامنه:

```nginx
server {
    listen 80;
    server_name ar.example.com;
    client_max_body_size 600M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 600s;
        proxy_send_timeout 600s;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/image-target-ar /etc/nginx/sites-enabled/image-target-ar
sudo nginx -t
sudo systemctl enable --now nginx
sudo systemctl reload nginx
sudo certbot --nginx -d ar.example.com
sudo nginx -t
sudo systemctl reload nginx
sudo certbot renew --dry-run
```

در Certbot ریدایرکت HTTP به HTTPS را فعال کنید. اگر symlink از قبل وجود دارد، آن را دوباره نسازید. کانفیگ دامنه سرویس‌های دیگر را دست‌کاری نکنید.

اگر UFW فعال است، ابتدا پورت واقعی SSH خود را مجاز کنید تا دسترسی قطع نشود؛ سپس `80/443` را باز کنید. روی سرور مشترک، UFW را بدون بررسی قوانین موجود فعال نکنید. پورت `3000` در روش Nginx نیازی به دسترسی عمومی ندارد.

## 8. دائمی‌کردن PM2 پس از Restart سرور

صرف `pm2 save` کافی نیست؛ سرویس startup هم باید نصب شود:

```bash
pm2 save
pm2 startup systemd
```

دستور `sudo ...` چاپ‌شده توسط PM2 را **عیناً اجرا کنید**؛ مسیر Node، نام کاربر و مسیر home در آن مهم است. سپس:

```bash
pm2 save
sudo systemctl is-enabled "pm2-$(id -un)"
sudo systemctl status "pm2-$(id -un)" --no-pager
```

برای کاربر root نام سرویس `pm2-root` است. بعد از تغییر نسخه یا مسیر Node، startup PM2 را هم مطابق خروجی جدید PM2 به‌روز کنید.

تست reboot را فقط در زمان مناسب و با اطلاع از اثر آن روی تمام سرویس‌های سرور انجام دهید. پس از reboot و ورود مجدد:

```bash
pm2 status
curl --fail http://127.0.0.1:3000/health
curl --fail https://ar.example.com/health
```

## 9. تنظیم اولیه و تست روی موبایل

برای نصب جدید مسیر اولیه پنل `/manager` است. برای دیتای منتقل‌شده، مسیر فعلی را از فایل تنظیمات بخوانید:

```bash
cd /opt/image-target-ar
node -e 'console.log("/"+require("./storage/settings.json").adminPath)'
```

- پنل را با HTTPS باز کنید؛ رمز قوی مدیریت و تکرارش را تعیین کنید. گزینه رد کردن تنظیم رمز، پنل را در حالت باز نگه می‌دارد.
- نام اپ، لوگو، مسیر پنل، نمایش لینک مدیریت، اطلاعیه و حالت تعمیر را تنظیم کنید.
- یک کارت تست آپلود کنید و Mind آن را بسازید؛ برای کالکشن، بعد از انتخاب اعضا `Build Mind` را بزنید.
- لینک کارت: `https://ar.example.com/ar?name=your-card`
- لینک کالکشن: `https://ar.example.com/ar?collection=your-collection`
- در Safari آیفون و Chrome اندروید اجازه دوربین، صدا، جای‌گیری ویدئو روی تارگت، بستن دوربین و نصب PWA را تست کنید.

در صورت تغییر دامنه، QRهای چاپ‌شده قبلی خودکار تغییر نمی‌کنند؛ QR جدید بگیرید یا ریدایرکت دامنه قبلی را نگه دارید. PWA نصب‌شده دامنه قبلی هم خودکار به دامنه جدید منتقل نمی‌شود.

کنترل سلامت:

```bash
curl --fail https://ar.example.com/health
curl --fail https://ar.example.com/manifest.webmanifest
curl --fail https://ar.example.com/robots.txt
curl -I https://ar.example.com/
pm2 logs image-target-ar --lines 50 --nostream
```

هدر `X-Robots-Tag` و `robots.txt` با `Disallow: /` باید وجود داشته باشند. این‌ها درخواست عدم ایندکس هستند، نه مانع امنیتی در برابر ربات‌های متخلف؛ برای صفحات خصوصی رمز فعال کنید.

## 10. آپدیت، بکاپ و عیب‌یابی

قبل از آپدیت از storage و نسخه سورس فعلی بکاپ بگیرید. تنظیم PM2 را که برای سرور جدید تغییر داده‌اید حفظ کنید و کانفیگ SSL سرور قبلی را روی آن برنگردانید.

```bash
cd /opt/image-target-ar
git status
# تغییرات محلی کانفیگ را ابتدا حفظ/مدیریت کنید؛ از reset --hard استفاده نکنید.
git pull --ff-only
npm ci --ignore-scripts
npm test
npm run build
# فقط پس از موفقیت Build:
pm2 reload image-target-ar --update-env
pm2 save
curl --fail https://ar.example.com/health
```

Build روی همان پوشه زنده، فایل‌های dist را حین ساخت تغییر می‌دهد؛ برای انتشار بدون وقفه، نسخه جدید را در مسیر جدا Build و پس از تست جایگزین کنید. هنگام انتقال سورس، `storage/`، `backups/` و `logs/` را حذف یا با نسخه خالی جایگزین نکنید.

| خطا | بررسی |
| --- | --- |
| `Production build not found` | `npm run build` و وجود `dist/index.html` |
| `SSL_KEY_PATH or SSL_CERT_PATH does not exist` | روش HTTPS انتخابی و متغیرهای باقی‌مانده PM2 |
| Nginx پاسخ `502` می‌دهد | وضعیت PM2، `/health` داخلی و HTTP/HTTPS بودن upstream |
| سایت باز است ولی دوربین نه | HTTPS معتبر، اجازه دوربین، Safari/Chrome و محدودیت WebView/iframe میزبان |
| بعد از reboot برنامه خاموش است | startup systemd، کاربر درست PM2 و ذخیره لیست با `pm2 save` |
| آپلود پاسخ `413` می‌دهد | `client_max_body_size` و محدودیت فایل برنامه؛ سقف فعلی هر فایل رسانه `120MiB` و آرشیو Restore برابر `500MiB` است |
| کارت‌ها ناپدید شده‌اند | مسیر `STORAGE_DIR`، انتقال کامل storage و مالکیت فایل‌ها |
| لینک کالکشن پاسخ `409` می‌دهد | ساخت مجدد Mind پس از تغییر اعضا/ترتیب |
| رمز پنل فراموش شده | بخش «ریست رمز پنل مدیریت» در README |

قفل تلاش‌های ناموفق در حافظه است؛ `pm2 restart image-target-ar` آن را پاک می‌کند و رمزها را تغییر نمی‌دهد. Restart همین برنامه روی تجربه‌های فعال اثر دارد.

## 11. روش جایگزین: HTTPS مستقیم Node

اگر نمی‌خواهید Nginx استفاده کنید و گواهی معتبر و قابل‌خواندن دارید، در `ecosystem.config.cjs` مسیر واقعی گواهی سرور جدید را وارد کنید:

```js
env: {
  NODE_ENV: 'production',
  HOST: '0.0.0.0',
  PORT: 3000,
  STORAGE_DIR: './storage',
  SSL_KEY_PATH: '/your/secure/path/privateKey.pem',
  SSL_CERT_PATH: '/your/secure/path/fullchain.pem',
},
```

کاربر PM2 باید امکان خواندن گواهی و پیمایش پوشه‌های مسیر را داشته باشد؛ برای حل مشکل دسترسی، کلید خصوصی را عمومی یا `777` نکنید. مسیر `/root/cert` برای کاربر غیر root معمولاً قابل دسترسی نیست.

```bash
cd /opt/image-target-ar
pm2 startOrReload ecosystem.config.cjs --update-env
pm2 save
curl --fail https://ar.example.com:3000/health
```

پورت `3000` را در فایروال سرور/ارائه‌دهنده مجاز کنید. آدرس عمومی این روش `https://ar.example.com:3000` است؛ گواهی باید با همین دامنه سازگار باشد. بعد از تمدید گواهی، PM2 را Reload کنید چون Node گواهی را هنگام شروع می‌خواند. دائمی‌کردن PM2 در بخش 8 برای این روش هم لازم است.

## چک‌لیست تحویل

- [ ] سورس و dependencyها نصب، تست واحد و Build موفق
- [ ] storage کامل، مالکیت صحیح و بکاپ امن
- [ ] HTTPS معتبر، بدون استفاده از `curl -k` برای تست نهایی
- [ ] رمز مدیریت تعیین‌شده و مسیر پنل مشخص
- [ ] PM2 آنلاین، لیست ذخیره و startup systemd فعال
- [ ] `/health` داخلی و عمومی موفق
- [ ] تست واقعی کارت، کالکشن، صدا و PWA روی iOS و Android
- [ ] تمدید SSL تست‌شده و دامنه QRها درست
