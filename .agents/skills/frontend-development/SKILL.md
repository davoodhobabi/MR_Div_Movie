---
name: frontend-development
description: DMovie UI conventions for Expo client and Vite admin. Use for any page, component, style, player chrome, or admin UI change. Also use when the user mentions Figma, layout, or frontend.
paths:
  - client/**
  - admin/**
---

# Frontend development

قوانین هسته. جزئیات را فقط در صورت نیاز از فایل لینک‌شده بخوان.

## Scope

فقط همان چیزی را بساز که تسک خواسته. helper حدسی و ریفکتور جانبی نساز.

## Reuse

اول `client/components/`، `client/constants/theme.ts` و `client/constants/strings.ts` را بگرد. رنگ، فاصله، شعاع و فونت جدید نساز.

فهرست کامپوننت‌ها: [components.md](components.md)

## فایل‌ها

کنار کامپوننت یا صفحه:

- UI در `Name.tsx`
- منطق و هوک در `Name.logical.ts`
- استایل در `Name.style.ts`
- نوع در `Name.type.ts`

الگوی موجود را دنبال کن. اگر فایلی هنوز این تقسیم را ندارد، برای تغییر جدید همان تقسیم را بساز.

## Design

- با فیگما: فریم را قبل و حین کار بخوان. ترتیب، متن و عنصر را عوض نکن. دسکتاپ و موبایل جدا. مقدار حدسی ممنوع.
- بدون فیگما: فقط توکن و کامپوننت موجود. stateهای خالی، لودینگ، خطا و موفقیت را در تسک مشخص کن.

## Verify

جزئیات: [ui-verify.md](ui-verify.md)

Typecheck کافی نیست. صفحه را واقعاً باز کن و جریان را جلو ببر. اگر کار به پخش مربوط است اسکیل `playback-quality` را هم اجرا کن.

قبل از عوض کردن امضای کامپوننت مشترک، همهٔ callerها را پیدا کن.
