# DMovie

نقشهٔ پروژه برای ایجنت. جزئیات در لایه‌های پایین است؛ این فایل را کوتاه نگه دار.

## استک

- `client/`: Expo SDK 57، React Native 0.86، React 19.2.3، expo-router، expo-video
- `server/`: Bun API، MySQL، ffmpeg، CloudLinux Passenger
- `admin/`: Vite + React، مسیر پروداکشن `/admin`
- پروداکشن: https://movie.mr-div.ir

قبل از هر تغییر Expo/کلاینت، مستند همان نسخه را بخوان: https://docs.expo.dev/versions/v57.0.0/

## دستورها

- کلاینت وب: `npm run client` (پورت Expo وب)
- API: `npm run server:dev`
- ادمین: `npm run admin` (پورت 5174)
- تایپ‌چک کلاینت: `cd client && npx tsc --noEmit`
- بیلد ادمین: `cd admin && npm run build`
- چک سرور: `npm run check` یا `npm run check:server`
- دیپلوی: فقط وقتی کاربر گفت. از `server/`: `node scripts/deploy-site.cjs --skip-bun --skip-ffmpeg --skip-apks`

## قوانین طلایی

- TypeScript همه‌جا که پروژه TypeScript است
- منطق در `*.logical.ts`، استایل در `*.style.ts`، نوع در `*.type.ts`
- UI و منطق جدا؛ منطق داخل هوک/`logical`
- کامنت داخل کد نگذار مگر کاربر بگوید
- فایل MD جدید نساز مگر کاربر بگوید؛ استثنا همین ساختار AI است
- مقدار فیگما را حدس نزن؛ یا از فیگما بخوان یا بگو دسترسی نداری
- راز، توکن، رمز، `.env` و URL منبع مدیا را چاپ نکن
- commit/push فقط با درخواست کاربر
- کار UI وب را در مرورگر واقعی چک کن؛ typecheck به‌تنهایی کافی نیست
- اگر قانون کسب‌وکار یا API مبهم بود حدس نزن؛ بپرس یا تسک را blocked کن

## نقشه

| لایه | مسیر | کی لود شود |
|---|---|---|
| اسکیل‌ها | `.agents/skills/` | وقتی تسک با description یا paths جور است |
| دانش دامنه | `docs/domains/` | وقتی اسکیل یا تسک لینک داد |
| تسک جاری | `tasks/` | فقط همان تسک |
| کیفیت پخش | `.agents/skills/playback-quality/` و `docs/domains/playback/quality.md` | وقتی کاربر گفت کیفیت پخش را چک/اصلاح کن |

`CLAUDE.md` به همین فایل اشاره می‌کند. `.cursor/skills` و `.claude/skills` به `.agents/skills` لینک هستند.

## دامنه‌ها

- احراز هویت: `docs/domains/authentication/`
- کاتالوگ: `docs/domains/catalog/`
- پیشرفت پخش: `docs/domains/progress/`
- پخش ویدیو: `docs/domains/playback/`
- ادمین: `docs/domains/admin/`

دانش دامنه پیش‌نویس است تا انسان بازبینی کند.
