# Session rules

وضعیت: پیش‌نویس برای بازبینی انسان.

منبع: `server/src/auth/authTokens.ts` و `client/lib/auth/session.ts`

- access token حدود ۱۵ دقیقه اعتبار دارد
- media token حدود ۶ ساعت اعتبار دارد
- کلاینت حدود ۶۰ ثانیه قبل از انقضای access یا media رفرش می‌کند
- درخواست‌های کاتالوگ و پیشرفت با Bearer می‌روند؛ 401 یک بار refresh و retry دارد
- URL مدیا/HLS پارامتر `mt` می‌گیرد
- عوض شدن فقط `mt` نباید پخش را از نو شروع کند
