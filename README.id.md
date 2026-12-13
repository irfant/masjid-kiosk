# Masjid Kiosk

**Sistem informasi masjid yang gratis dan sumber terbuka, untuk masjid di Indonesia.** Satu Raspberry Pi kecil di masjid menyalakan TV di ruang sholat dan menyajikan halaman yang bisa dibuka jamaah di ponsel lewat Wi-Fi masjid sendiri. Pengurus mengubah isinya dari dasbor web. Semuanya tetap berjalan walau internet mati.

[English](README.md) · [Rancangan](docs/specs/2026-11-22-masjid-kiosk-design.md) · [Rencana](ROADMAP.md) · [Cara berkontribusi](CONTRIBUTING.md#bahasa-indonesia)

| TV ruang sholat | Ponsel jamaah | Dasbor pengurus |
|---|---|---|
| ![Layar TV: hitung mundur sholat berikutnya, jadwal hari ini, khutbah, pengumuman, foto](docs/plan-2-preview/hub-tv.png) | ![Halaman ponsel: sholat berikutnya, jadwal, Al-Qur'an, kajian, rekaman](docs/plan-3-preview/phone-home-320.png) | ![Ringkasan dasbor](docs/plan-2-preview/dashboard-overview.png) |

## Mengapa

Banyak masjid masih mengumumkan jadwal sholat, khatib Jumat, kajian, dan pengumuman lewat kertas atau dari mulut ke mulut. Layar komersial butuh biaya bulanan dan sering menampilkan iklan. Masjid Kiosk dibuat agar **tetap gratis untuk setiap masjid, tanpa iklan di ruang sholat**. Perangkatnya murah dan bisa diganti sendiri oleh pengurus, dan tetap berjalan tanpa internet.

## Fitur

- **Jadwal sholat yang bisa dipercaya.** Waktu sholat mengikuti metode dan ihtiyat Kemenag, lengkap dengan hitung mundur iqamah dan tanggal Hijriah. Hub tidak akan menampilkan jadwal dari jam yang tidak bisa dipercaya; hub memberi tahu bahwa jamnya belum benar.
- **TV ruang sholat.** Menampilkan sholat berikutnya, jadwal hari ini, khutbah Jumat, pengumuman, agenda masjid, hadits atau kutipan harian, serta foto dan video pendek, dengan beberapa pilihan tema. Layar menjadi tenang saat sholat berlangsung.
- **Halaman ponsel lewat Wi-Fi masjid.** Jamaah cukup tersambung ke Wi-Fi masjid, lalu halamannya terbuka sendiri. Isinya jadwal sholat, Al-Qur'an lengkap dengan terjemahan Indonesia dan Inggris serta murattal per ayat, jadwal kajian, dan rekaman kajian. Ponsel tidak bisa mengakses internet atau ponsel lain lewat Wi-Fi ini.
- **Dasbor pengurus.** Pengurus utama dan editor mengubah jadwal, pengumuman, khutbah, kajian, foto, video, dan rekaman dari peramban mana pun, dalam bahasa Indonesia atau Inggris. Perubahan sampai ke hub pada sinkronisasi berikutnya (setiap 5 menit). Video otomatis dibuatkan versi kecil untuk ponsel.
- **Tetap jalan tanpa internet.** Hub menyimpan isi terakhir yang dikirim dan berjalan penuh tanpa internet. Internet hanya dipakai untuk mengubah isi dan sinkronisasi.
- **Banyak masjid.** Satu dasbor melayani banyak masjid, dan data tiap masjid terpisah.

## Status

Masih tahap awal dan belum dipasang di masjid. Bagian inti sudah dibangun dan diuji di komputer pengembang: inti hub, dasbor, halaman ponsel, Al-Qur'an, dan hotspot Wi-Fi. Langkah berikutnya adalah uji 7 hari di perangkat asli dengan ponsel jamaah. Lihat [ROADMAP.md](ROADMAP.md).

Sebelum murattal dan terjemahan Al-Qur'an dipakai di masjid, izin penggunaannya masih perlu dipastikan (lihat [CREDITS.md](CREDITS.md)).

## Perangkat

| Barang | Fungsi |
|---|---|
| Raspberry Pi 4 1 GB, casing, adaptor daya, kartu 32 GB | hub: TV, halaman ponsel, hotspot, sinkronisasi |
| Raspberry Pi Zero 2 W (opsional) | layar tambahan, misalnya di ruang jamaah perempuan |
| TV apa saja dengan HDMI | tampilan |
| Access point (opsional) | untuk masjid dengan lebih dari sekitar 20 ponsel sekaligus |

## Untuk pengembang

Panduan teknis lengkap (struktur proyek, urutan build, menjalankan di komputer sendiri, hotspot, dan tes) ada di [README bahasa Inggris](README.md#developer-guide). Pesan, label, dan teks antarmuka tersedia dalam bahasa Indonesia dan Inggris. Bantuan menerjemahkan dan menguji di masjid sangat diharapkan.

## Lisensi

Kode: [AGPL-3.0](LICENSE). Dokumentasi: [CC BY-SA 4.0](docs/LICENSE.md). Font, foto, teks dan terjemahan Al-Qur'an, audio murattal, dan data Kemenag memakai lisensinya masing-masing: lihat [CREDITS.md](CREDITS.md).
