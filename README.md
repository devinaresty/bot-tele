# AI Catalog & Order Telegram Bot

Bot Telegram berbasis **NestJS**, **PostgreSQL + Prisma**, **Telegram Bot API (Webhook)**, dan **Gemini API (`@google/genai`)** yang menggabungkan pengalaman **button-driven catalog & auto-order** dengan **asisten AI customer service & rekomendasi produk**.

## Fitur Utama (MVP)
- **Onboarding Customer (`/start`)**: Registrasi nomor HP (validasi awalan `0` atau `62`) & email sebelum mengakses menu utama.
- **Menu Utama (Reply & Inline Keyboard)**: Statistik bot, `KATALOG`, `STOK`, `AKUN`, `DEPOSIT`, `PRIVATE MESSAGE`, dan `Produk Teratas` / `Pembeli Teratas`.
- **Katalog & Pemesanan Interaktif**: Pagination katalog bernomor, grid tombol nomor produk stok tersedia (`> 0`), kontrol jumlah pesanan real-time (`- Semua`, `+ Semua`, `-5`, `-1`, `+1`, `+5`), serta pilihan pembayaran (`SALDO DEPOSIT` / `QRIS`).
- **Gemini AI Assistant**: Menjawab pertanyaan natural, merekomendasikan produk berdasarkan katalog database via Function Calling, dan menjaga konteks percakapan.

## Tech Stack
- **Backend**: Node.js, TypeScript, NestJS
- **Database**: PostgreSQL + Prisma ORM
- **Messaging**: Telegram Bot API (Webhook)
- **AI**: Google Gemini API (`@google/genai`)
- **Automation (Opsional/Next Phase)**: n8n

## Progress Milestone
- [x] Inisialisasi repository & branching Git
- [ ] Setup project NestJS & skema database Prisma (dummy seed)
- [ ] Integrasi Telegram Webhook + alur onboarding (HP & Email)
- [ ] Fitur `KATALOG`, `STOK`, `AKUN`, `DEPOSIT`, & checkout tombol berantai
- [ ] Integrasi Gemini AI (`@google/genai` Function Calling) untuk CS & rekomendasi
- [ ] Pengujian end-to-end dengan bot Telegram aktif
