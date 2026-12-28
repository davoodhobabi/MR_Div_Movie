# Admin

وضعیت: پیش‌نویس برای بازبینی انسان.

اپ Vite در `admin/` است. پروداکشن روی `/admin` سرو می‌شود.

ورود با نام کاربری و رمز پنل به `POST /api/v2/admin/login` است. توکن در `localStorage` می‌ماند و درخواست‌ها هدر `X-Support-Admin` دارند.

تب‌ها: checks، inbox، push.
