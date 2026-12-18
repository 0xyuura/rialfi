# Breakdown app.rally.fun (analisis REA, 18 Desember 2026)

## Cara analisis ini dibuat

- **Akses.** app.rally.fun mengarahkan semua pengunjung dari wilayah server ini ke `/blocked`, dengan pesan "Rally is not available in your region due to regulatory restrictions". Pembatasan itu tidak diakali: tanpa VPN, tanpa login, tanpa memanggil API mereka.
- **Bahan yang dipakai.** Hanya aset publik yang dikirim ke browser biasa:
  - HTML halaman `/blocked`;
  - 67 file JavaScript yang dimuat halaman itu;
  - 1.180 chunk lazy yang dirujuk entry bundle, diunduh dari `/_nuxt/` sebagai file statis;
  - dua respons JSON yang dipanggil halaman itu sendiri: `/api/config/chains` dan `/api/config/tokens`.
  - `robots.txt` mengizinkan semua path.
- **Alat.** Skill `reverse-engineer-anything` (REA 7.2.0, `npx rea-agents@latest`). Perintah yang dijalankan: `analyze-javascript-application`, mode `structure-only`, dengan view `javascript-routes`.
  - Evidence aplikasi: `ev_5edfb3e0a6d9e22972037e5a6d77951374e2200fbacbbd1fc2b12b06ba7cf6e7`.
  - Evidence view: `ev_5302c7e2…`.
  - SHA-256 artefak: `b206474c…`.
  - Tabel route Nuxt dan string UI dibaca langsung dari teks bundle.
- **Batasan.** Semua temuan di bawah adalah fakta statis dari kode yang dikirim, bukan pengamatan saat aplikasi berjalan.
  - Ada-tidaknya route atau endpoint di bundle tidak membuktikan bahwa ia aktif, bisa diakses, atau dipakai.
  - Endpoint admin hanya dicatat namanya dan tidak pernah dipanggil.
  - Label di dokumen ini: **[O]** observasi langsung dari teks bundle, **[I]** inferensi.

## 1. Stack

| Bagian | Temuan |
|---|---|
| Frontend | Nuxt 3 (Vue), aset di `/_nuxt/`, hosting Vercel (Insights dan Speed Insights) [O] |
| Wallet | Reown AppKit + wagmi (`html-wagmi-1.8.19`); Coinbase Smart Wallet dan ERC-4337 smart account didukung [O] |
| Login | SIWE (`/api/auth/siwe/nonce`), lalu tautkan X (`/api/me/link-x/start`) dan Telegram [O] |
| Penilaian on-chain | GenLayer: kontrak "Intelligent Contract" dengan validator LLM yang harus mencapai konsensus ("Reaching consensus via Validator LLM's", "Validators couldn't agree") [O] |
| Chain pembayaran | Base, Solana, ZKsync Era (Terms of Service); daftar chain dan token dari `/api/config/chains` dan `/api/config/tokens` [O] |
| Data X | Proxy syndication (`/api/twitter/syndication/`), skor pengaruh **Sorsa** (`/api/admin/sorsa-usage`) [O] |
| Analitik | PostHog (feature flag, survei, product tour, eksperimen web), Sentry, Google Tag Manager [O] |
| Asisten AI | **Wingston**, agen di dalam app (`/api/agent/turn`, "Build it with Wingston") dan bot Telegram [O] |

## 2. Peta halaman (tabel route Nuxt)

Ada 37 route [O]:

- `/campaigns`: jelajah campaign.
  - Halaman campaign: `/:address`, dengan tab `tasks`, `briefing` dan `leaderboard`.
- `/campaigns/manage`: dashboard brand.
  - `create`.
  - Per kontrak `/:address`: `submissions`, `metrics`, `briefing`, `missions`, `reporting`, `targeting`, `distribution`.
- `/campaigns/targeted/:id`: campaign tertarget (KOL), dengan halaman `me`, `kols`, `brief`, `briefing`, `posts`, `start`, `drafts`, `lineup`.
- `/communities/:slug`: komunitas, dengan halaman `members`, `analytics`, `campaigns`, `leaderboard`, `elite-creators`.
- `/profile/:username`: profil, dengan tab `rates`, `onchain`, `activity`, `referrals`.
- Lainnya:
  - `/points/:slug` (poin per jenis);
  - `/rewards/advent`;
  - `/legal/*`;
  - `/theme`;
  - `/auth/error`.

## 3. Mesin campaign: periode per campaign, bukan epoch global

Temuan terpenting untuk keputusan RialFi menghapus epoch.

- **Waktu diatur per campaign.**
  - Tiap campaign punya *periode* sendiri: "A campaign can run up to 52 periods", "One period. Paid when it ends", "Each period pays its own share when it ends" [O].
  - Tidak ada jam epoch bersama untuk seluruh platform [I].
- **Pembayaran.**
  - "The pool pays out by score after each period" [O].
  - Pool didanai RLP atau USDC. Organisasi juga boleh memakai ERC-20 apa saja atau poin komunitas sendiri [O].
  - Brand bisa membatalkan periode berikutnya. Periode yang sudah selesai tetap dibayar [O].
- **Submit berkali-kali.**
  - "Only your best score this period counts toward the campaign leaderboard" [O].
  - Batas default 5 post per misi per periode [O].
- **Resubmit berbayar.**
  - Tweet dari periode lama bisa dinilai ulang dengan bayar RLP. Poinnya hanya engagement yang bertambah sejak penilaian terakhir [O].
- **Leaderboard campaign** punya dua tampilan:
  - "Creator leaderboard for the current period";
  - "Creator leaderboard across all periods" (sepanjang waktu) [O].
- **Gate kualitas.**
  - "GenLayer's AI jury is checking the post against the mission".
  - Post yang gagal boleh diperbaiki dan dikirim lagi selama periode masih buka [O].
- **Multiplier.**
  - Engagement dikali skor Sorsa akun, 1x sampai 2.5x.
  - Brand bisa memasang "external multiplier API" sendiri [O].
  - Multiplier 0x berarti post tidak memberi poin [O].
- **Diskon engagement.**
  - "Discounts applied to the raw engagement counts before they score. They never zero a submission" [O].
  - Preset bobot yang terlihat: "Quality and impressions", "Reposts and the quality of replies count most" [O].
- **Shadow scoring.**
  - Flag `shadow_engagement_scoring` menghitung skor versi baru di samping skor asli.
  - "These scores are not applied to any payout and nothing here is sent on-chain" [O].

## 4. Poin, peringkat global dan tier

- **RLP** adalah poin internal Rally. "RLP has no price: say the amount of RLP only" [O].
- **Sumber RLP:**
  - campaign;
  - spin harian dan spin per submit;
  - streak;
  - misi reward (follow X, gabung Discord, tautkan Wingston);
  - referral;
  - staking NFT ("Earn RLP for each full UTC day it stays staked") [O].
- **RLP juga dibelanjakan** untuk biaya submit, resubmit dan pembuatan campaign [O].
- **Peringkat global.**
  - "Weekly and monthly RLP rankings across Rally, plus leaderboard events that rank creators across a set of campaigns" [O].
  - Cut mingguan berjalan Minggu 23:59 UTC [O].
- **Tier adalah status saja.**
  - "Tiers are status only: they don't change RLP, rewards or rankings" [O].
  - Dihitung harian pukul 00:05 UTC dari rata-rata saldo RLP 30 hari [O].
  - Ada tier **Diamond** dan **Eclipse** ("Beyond Diamond") [O].
  - Panel admin "R1 tier runs" dan "eclipse calibration" mengatur ambang batasnya [O].

## 5. Produk untuk brand dan creator papan atas

- **Targeted campaign.**
  - "Brands paying chosen KOLs per post, with the money in escrow" [O].
  - Alurnya: offer, draft, approve, post, claim.
  - Draft yang tidak dijawab brand dalam 48 jam otomatis disetujui kontrak [O].
  - Dibayar USDC atau USDG dari escrow [O].
- **Inner Circle / Elite Creator.**
  - Creator terkurasi yang menetapkan tarif (`/profile/:username/rates`) dan menerima offer.
  - Ada gelombang seleksi dan program reaktivasi [O].
- **Komunitas.** Halaman organisasi dengan leaderboard, analitik dan daftar elite creator [O].
- **Wingston.** Membantu brand menyusun campaign ("Build it with Wingston"). Ada lint aturan campaign: `/api/me/campaign-rule-lint` [O].

## 6. Gamifikasi

- Spin harian ("Match two or three to win RLP").
- Streak, yang bisa dipulihkan.
- Advent calendar.
- Weekly free submission (hanya di campaign daily pool).
- Notifikasi push dan Telegram [O].

## 7. Admin dan operasional (nama endpoint saja)

Sekitar 90 endpoint `/api/admin/*` [O]:

- monitor kesehatan, yang mengecek database, jaringan GenLayer, antrean transaksi, Merkle root dan distribusi per periode;
- debugger hasil campaign;
- impersonate user;
- broadcast email dan Telegram;
- feature flag;
- whitelist NFT;
- pemantauan transaksi;
- statistik kohort, DAU dan revenue.

## 8. Arti temuan ini untuk RialFi

| Rally | RialFi setelah epoch dihapus (keputusan 18 Des 2026) |
|---|---|
| Waktu per campaign, tanpa jam global | Sama: campaign punya tanggal mulai dan akhir sendiri, tanpa epoch global |
| Leaderboard global mingguan dan bulanan berbasis RLP | Leaderboard RialFi dihitung **sepanjang waktu** (pilihan user), sinkron tiap 6 jam |
| Tier status-only dari rata-rata 30 hari | Tier RialFi tetap dari peringkat poin sepanjang waktu (Stone sampai Legend) |
| Gate kualitas di GenLayer (konsensus LLM) | RialFi: panel penilai di API, root skor diterbitkan ke Base Sepolia per sinkron, bukan per epoch |
| Best score per periode, resubmit berbayar untuk engagement baru | RialFi: satu skor per post, refresh engagement sekali setelah 72 jam, tanpa batas "epoch tutup" |
| Spin, streak, advent | Tidak diadopsi: bertentangan dengan prinsip "reputasi, bukan bayaran per post" (lihat infofi-references.md) |

Yang layak dipertimbangkan nanti, belum dikerjakan:

- **Shadow scoring.** Uji versi penilai baru tanpa memengaruhi skor.
- **"Only your best score counts".** Memberi ruang creator memperbaiki post tanpa memenuhi leaderboard.
- **Lint brief campaign** sebelum campaign dibuat.
