# Authentication

وضعیت: پیش‌نویس برای بازبینی انسان.

ورود کلاینت با `LoginGate` است تا وقتی نشست `in` نباشد. جفت‌سازی دستگاه هم از `pair` و `pair-scan` انجام می‌شود.

API v2: `server/src/auth/v2Api.ts`

- `POST /api/v2/auth/register`
- `POST /api/v2/auth/login`
- `POST /api/v2/auth/refresh`
- `POST /api/v2/auth/logout`
- جریان device: start / approve / poll

قوانین نشست: [session-rules.md](session-rules.md)
