---
name: agent-tasks
description: Task workflow for DMovie. Use when planning, writing, implementing, verifying, or reviewing a task, or when the user asks for a feature, fix, or task file.
---

# Agent tasks

هر کار از این شش قدم می‌رود. پلن داخل فایل تسک است، نه فقط داخل چت.

1. اگر قانون دامنه نوشته نشده، از روی کد پیش‌نویس `docs/domains/` بساز و برای بازبینی انسان علامت بزن.
2. تسک را در `tasks/` با قالب [task-template.md](task-template.md) بنویس: scope، out of scope، definition of done، verify.
3. یک تسک در هر نشست. فقط همان scope را بساز. از کامپوننت و الگوی موجود استفاده کن.
4. اول typecheck/lint، بعد جریان واقعی. برای UI وب صفحه را در مرورگر باز کن. برای پخش، اسکیل `playback-quality` را کامل اجرا کن.
5. diff را با اسکیل مربوط و definition of done خودت مرور کن.
6. درس تکراری را به اسکیل، دامنه، یا چک واقعی برگردان.

اگر طراحی فیگما هست، لینک فریم دقیق را در تسک بگذار و مقدار را از فیگما بخوان. اگر فیگما در دسترس نبود تسک blocked است.

اگر API، قانون دامنه، یا طراحی مبهم بود حدس نزن. سؤال دقیق بنویس یا status را `blocked` کن.

ایجنت merge نمی‌کند، به شاخهٔ مشترک push نمی‌کند، و status را `done` نمی‌گذارد مگر کاربر بگوید.
