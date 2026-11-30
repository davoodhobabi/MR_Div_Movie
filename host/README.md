# DMovie روی هاست Node (سی‌پنل)

یک اپ: `/api` سرویس زیرنویس و کاتالوگ، بقیه مسیرها خود وب‌اپ.

کاتالوگ دیگر داخل اپ باندل نمی‌شود. مرجع فهرست و متادیتا همین سرور است.

## فایل‌ها

- `package.json`
- `server.js`
- `catalogDb.cjs` / `catalogApi.cjs` / `update-catalog.cjs` / `parseArchive.cjs`
- `folderListingProxy.cjs`
- `mkvSubtitles.js`
- `dist/` (خروجی Expo)

## سی‌پنل

این بسته را **جایگزین** اپ قبلی روی `movie.mr-div.ir` کن (همان Application root).

- Node ۲۲+ (برای `node:sqlite`)
- Application startup file: `server.js`
- فقط **Start App** (نه Run Start جداگانه)
- پورت از `PORT`

بعد از استارت:

- `http://movie.mr-div.ir/` → اپ
- `http://movie.mr-div.ir/health` → `{"ok":true,"service":"dmovie-host"}`
- `http://movie.mr-div.ir/api/catalog/version` → نسخهٔ فهرست
- `http://movie.mr-div.ir/api/catalog/index` → فهرست سبک
- `http://movie.mr-div.ir/api/catalog/title/tt0111161` → لینک‌ها و متادیتا
- `http://movie.mr-div.ir/title/tt0111161` → صفحه فیلم
- `http://movie.mr-div.ir/api/episodes?url=` → لیست قسمت‌های سریال
- `http://movie.mr-div.ir/api/media-stream?url=` → remux زندهٔ MKV→MP4 برای Safari/آیفون
- `http://movie.mr-div.ir/health` → باید `"ffmpeg": true` باشد

برای پخش SoftSub روی آیفون، باینری ffmpeg لینوکس در `vendor/ffmpeg` لازم است
(`npm run host:ffmpeg` قبل از دیپلوی آن را می‌گیرد).

`npm start` یا `node server.js`.

## کاتالوگ

دیتابیس SQLite خارج از پوشهٔ دیپلوی است تا FTP آن را عوض نکند. پیش‌فرض، کنار ریشهٔ اپ:

`../private/catalog.sqlite`

روی سی‌پنل بهتر است مسیر قابل‌نوشتن را خودتان بدهید، مثلاً:

`CATALOG_DB_PATH=/home/USER/dmovie-catalog/catalog.sqlite`

کلید TMDB (نسخهٔ ۳، یا توکن خواندن JWT) را در یک خط داخل فایلی کنار دیتابیس بگذار:

`private/tmdb.key`

اگر دیتابیس جای دیگری است، `tmdb.key` را در همان پوشهٔ `CATALOG_DB_PATH` بگذار.

جاب هفتگی، یکشنبه ساعت ۴ صبح. `flock` جلوی اجرای هم‌زمان را می‌گیرد؛ خود اسکریپت هم قفل فایل کنار دیتابیس دارد.

```bash
flock -n /tmp/dmovie-catalog.lock \
  /usr/bin/node /home/USER/movie.mr-div.ir/update-catalog.cjs
```

اولین بار برای حدود ۱۴ هزار عنوان یکی دو ساعت طول می‌کشد. بعد از آن فقط عنوان تازه و متادیتای قدیمی‌تر از ۷ روز گرفته می‌شود. برای هر سریال، پوشهٔ هر کیفیت هم خوانده می‌شود و فهرست قسمت‌ها در دیتابیس می‌ماند تا صفحهٔ سریال منتظر آن لود نماند. فهرست قسمت هر ۷ روز، یا زودتر اگر آرشیو تعداد قسمت بیشتری اعلام کند، تازه می‌شود. خلاصهٔ فارسی اگر در TMDB نباشد از ویکی‌پدیای فارسی پر می‌شود.

اگر دانلود آرشیو لازم نیست و فایل محلی دارید:

`CATALOG_SOURCE_FILE=/path/to/10_thous.js node update-catalog.cjs`
