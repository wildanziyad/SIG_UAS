# Titik Skena — Dashboard WebGIS Jakarta Selatan (Pasar Minggu & Jati Padang)

Proyek **UAS / Project 2 Sistem Informasi Geografis (SIG)** berbasis **Django + SQLite + Leaflet.js + Chart.js** untuk pemetaan **Persebaran Coffee Shop** dan **Pos Pemadam Kebakaran Resmi** di Jakarta Selatan.

## Wilayah Kajian
- **Kabupaten / Kota:** Kota Administrasi Jakarta Selatan
- **Kecamatan:** Kecamatan Pasar Minggu
- **Kelurahan:** Kelurahan Jati Padang

## Halaman & Hak Akses
- **Dashboard Utama (`http://127.0.0.1:8000/`):**
  Peta interaktif 4 mode, video banner real-footage, cuaca real-time (Open-Meteo), kontak darurat Damkar `112` resmi, analisis jarak terdekat Haversine & radius 1.5 km, grafik statistik, CRUD langsung, dan ekspor GeoJSON/CSV.
- **Login & Panel Admin (`http://127.0.0.1:8000/login/` → `http://127.0.0.1:8000/panel-admin/`):**
  - **Username:** `admin`
  - **Password:** `admin123`
  - Dilengkapi sidebar khusus per halaman (*Beranda Admin*, *Coffee Shop*, *Pos Damkar*, *Peta Editor*, *Ekspor & Log*), video khusus admin bersuara tenang, serta akses ke Django Admin (`/admin/`).

## Sumber Dataset Resmi (Non-Dummy)
1. **Persebaran Coffee Shop (138 lokasi nyata):** Google Maps (Jati Padang & Pasar Minggu, lengkap rating & ulasan) dan OpenStreetMap (Jakarta Selatan).
2. **Persebaran Pos Pemadam Kebakaran (42 lokasi resmi):** Portal resmi Dinas Gulkarmat DKI Jakarta — Sudin Jakarta Selatan (`pemadam.jakarta.go.id`).
3. **Batas Wilayah Administrasi GeoJSON:** Poligon resmi Kota Jakarta Selatan, Kecamatan Pasar Minggu, dan Kelurahan Jati Padang.

## Cara Menjalankan Setelah Clone dari GitHub
1. Buat virtual environment & install Django:
   ```powershell
   python -m venv venv
   .\venv\Scripts\pip.exe install -r requirements.txt
   ```
2. Jalankan server Django (database `db.sqlite3`, video, gambar, dan akun admin sudah siap pakai):
   ```powershell
   .\venv\Scripts\python.exe manage.py runserver
   ```
   *(Atau di VS Code cukup tekan **`F5`**).*
3. Buka di browser:
   - Dashboard: `http://127.0.0.1:8000/`
   - Login Admin: `http://127.0.0.1:8000/login/`

> **Tips:** Jika ingin mereset data ke kondisi awal resmi, jalankan:
> ```powershell
> .\venv\Scripts\python.exe manage.py seed_real_data --reset
> ```
