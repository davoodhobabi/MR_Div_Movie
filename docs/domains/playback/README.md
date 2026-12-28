# Playback

وضعیت: پیش‌نویس برای بازبینی انسان.

صفحه عنوان `VideoPlayer` را با `initialTime` باز می‌کند.

- وب: برای MKV و فرمت‌های پشتیبانی‌نشده HTML5 از HLS سرور و hls.js استفاده می‌شود
- اندروید: expo-video با HLS سرور برای همان فرمت‌ها
- iOS: `VideoPlayer.ios.tsx` با VLC

زیرنویس وب از MKV استخراج و روی overlay از `video.currentTime` کشیده می‌شود.

کیفیت قابل قبول پخش: [quality.md](quality.md)
