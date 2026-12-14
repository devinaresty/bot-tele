# AI Catalog & Order Telegram Bot

Bot Telegram berbasis **NestJS**, **PostgreSQL + Prisma**, **Telegram Bot API (`grammy`)**, dan **Gemini API (`@google/genai`)** yang menggabungkan pengalaman **button-driven catalog & auto-order** dengan **asisten AI customer service & rekomendasi produk**.

## Struktur Branch GitHub
Proyek ini dibagi ke beberapa branch sesuai layer sistem agar progress pengembangan mudah dipantau:
- `main` — Rilis stabil & dokumentasi utama
- `backend/core-database` — Fondasi NestJS, konfigurasi Prisma ORM, skema PostgreSQL, dan data katalog dummy
- `telegram/bot-flow` — Integrasi Telegram Bot API (Webhook/Polling), onboarding HP (`0`/`62`) & email, Reply/Inline Keyboard, `KATALOG`, `STOK`, `AKUN`, `DEPOSIT`, dan checkout berantai
- `ai/gemini-agent` — Integrasi `@google/genai` Function Calling untuk CS natural, rekomendasi produk, dan memori percakapan

## Fitur Utama (MVP)
- **Onboarding Customer (`/start`)**: Registrasi nomor HP (validasi awalan `0` atau `62`) & email sebelum mengakses menu utama.
- **Menu Utama (Reply & Inline Keyboard)**: Statistik bot, `KATALOG`, `STOK`, `AKUN`, `DEPOSIT`, `PRIVATE MESSAGE`, `Produk Teratas`, dan `Pembeli Teratas`.
- **Katalog & Pemesanan Interaktif**: Pagination katalog bernomor, grid tombol nomor produk stok tersedia (`> 0`), kontrol jumlah pesanan real-time (`- Semua`, `+ Semua`, `-5`, `-1`, `+1`, `+5`), serta pilihan pembayaran (`SALDO DEPOSIT` / `QRIS`).
- **Gemini AI Assistant**: Menjawab pertanyaan natural, merekomendasikan produk berdasarkan katalog database via Function Calling, dan menjaga konteks percakapan.

## Tech Stack
- **Backend**: Node.js, TypeScript, NestJS
- **Database**: PostgreSQL + Prisma ORM
- **Messaging**: Telegram Bot API (`grammy`)
- **AI**: Google Gemini API (`@google/genai`)
- **Automation (Opsional/Next Phase)**: n8n

## Setup Lokal
1. Salin `.env.example` menjadi `.env` dan isi `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, dan `GEMINI_API_KEY`.
2. Jalankan PostgreSQL (atau `docker compose up -d`).
3. Install dependencies & sinkronkan database:
   ```bash
   npm install
   npx prisma generate
   npx prisma db push
   npm run prisma:seed
   ```
4. Jalankan server:
   ```bash
   npm run start:dev
   ```
