---
name: playback-quality
description: Checks and fixes DMovie playback quality. Use when the user says کیفیت پخش را چک کن, کیفیت پخش را اصلاح کن, پخش مشکل دارد, subtitle desync, audio cut, video jump, playback stall, resume, or token refresh restart. Also use when changing player, HLS, subtitles, audio tracks, or resume.
paths:
  - client/components/VideoPlayer.tsx
  - client/components/VideoPlayer.ios.tsx
  - client/components/WebHlsVideo.tsx
  - client/lib/player/**
  - client/app/title/**
  - server/src/media/mediaHls.ts
  - server/src/media/mkvSubtitles.ts
---

# کیفیت پخش

هر وقت کاربر گفت کیفیت پخش را چک کن، کیفیت پخش را اصلاح کن، پخش مشکل دارد، یا مورد مشابه، همهٔ موارد `docs/domains/playback/quality.md` را روی همان نشست واقعی بررسی کن. یک مورد سبز برای بقیه کافی نیست.

اگر هر مورد رد شد، همان را اصلاح کن و دوباره همهٔ فهرست را بررسی کن.
