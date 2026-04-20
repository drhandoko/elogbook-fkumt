# E-Logbook Kepaniteraan Klinik — FK Universitas Murni Teguh

Aplikasi e-logbook untuk mahasiswa Program Profesi Dokter FK UMT.

## Fitur
- Login per role: Mahasiswa, Supervisor, Komkordik, Admin
- 14 stase sesuai kurikulum FK UMT
- Log kasus & tindakan dengan verifikasi supervisor
- Kehadiran harian
- Refleksi mingguan (dengan indikator perasaan)
- Penilaian DOPS / Mini-CEX / Nilai Akhir
- Feedback supervisor
- Export PDF per mahasiswa per stase
- Bilingual (Indonesia / English)

## Default Login
- Username: `admin` | Password: `admin123`

## Tech Stack
- Node.js + Express
- SQLite (better-sqlite3)
- Vanilla JS frontend
- PDFKit untuk export PDF

## Deploy ke Render
1. Push ke GitHub
2. New Web Service → Docker
3. Health check: `/api/healthz`

## Struktur
```
src/
  server.js     # Express API
  database.js   # SQLite schema & seed
public/
  index.html    # SPA frontend
db/             # SQLite files (auto-created, tidak di-commit)
```
