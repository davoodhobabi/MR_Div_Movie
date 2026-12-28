---
name: backend-development
description: DMovie Bun API conventions. Use for server routes, auth, catalog, media, HLS, admin API, jobs, or deploy questions.
paths:
  - server/**
---

# Backend development

ورود: `server/src/index.ts`

- منطق در `*.logical.ts`، نوع در `*.type.ts`
- راز و مقدار `.env` را لاگ نکن
- پروداکشن `.env` را حدسی overwrite نکن
- HLS: [hls.md](hls.md)
- دامنه پخش: `docs/domains/playback/`

## چک

- محلی: `npm run check`
- سرور: `npm run check:server`
- سلامت: `GET /health`

دیپلوی فقط با درخواست کاربر. دستور در `AGENTS.md` است.

اگر شکل API یا قانون دامنه معلوم نبود حدس نزن.
