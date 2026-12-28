# HLS

فایل اصلی: `server/src/media/mediaHls.ts`

- پلی‌لیست: `/api/media-hls` و `/api/media-hls.m3u8` و معادل v2
- سگمنت: `/api/media-hls/{session}/{index}.ts`
- query: `url` منبع، `mt` توکن مدیا، `audio` ایندکس صدا، `meta=1` برای ترک‌های صدا
- سگمنت حدود ۱۰ ثانیه، پنجرهٔ encode و prefetch جلوتر از پلی‌هد
- سگمنت آماده‌نشده می‌تواند 503 با `Retry-After: 1` بدهد
- زیرنویس MKV: `server/src/media/mkvSubtitles.ts` و `/api/subtitles`

کیفیت پخش را فقط با سبز بودن 200 نسنج. تأخیر چندثانیه‌ای، 503 تکراری و status 0 هم مشکل است. چک کامل در اسکیل `playback-quality`.
