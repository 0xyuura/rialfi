# Referensi InfoFi: Creator Wire, Kaito, Nucleus, Rally

Dianalisa 16 Desember 2026 dari server cloud sesi ini, lewat dua cara:

1. **Browser headless:** dibuka di desktop 1440 dan mobile 390, dengan merekam request jaringan, font dan warna.
2. **Bundle JavaScript publik tiap situs:** dibaca untuk melihat route, endpoint API, skema data dan copy.

Tidak ada akun yang dibuat dan tidak ada login.

| Situs | Bisa dibuka? | Sumber analisa |
|---|---|---|
| app.creatorwire.xyz | Hanya halaman sign-in (semua halaman lain butuh login X) | Halaman sign-in + bundle JS (7,6 MB, berisi semua route dan skema) |
| app.rally.fun | Diblokir region: "Rally is not available in your region due to regulatory restrictions" | Bundle Nuxt (64 chunk) |
| nucleus.codes | Ya, semua halaman publik | Halaman + bundle Next.js. Datanya kosong karena `api.nucleus.codes` tidak ada di allowlist jaringan sesi ini |
| kaito.ai | Tidak: Cloudflare "Just a moment..." menolak browser otomatis | Tidak ada data live. Bagian Kaito di bawah berasal dari pengetahuan umum, belum diverifikasi |

---

## 1. Creator Wire (app.creatorwire.xyz)

**Posisi:** marketplace tempat brand "booking" creator X yang sudah diverifikasi. Creator memasang tarif, menerima campaign, melacak deliverable dan menarik bayaran dalam USDC.
Meta: "Creator Wire is where brands book verified creators on X."

### Frontend
- **Framework dan routing:**
  - Vite + React SPA dengan React Router.
  - Route: `/welcome`, `/sign-in`, `/setup`, `/get-paid`, `/campaigns`, `/campaigns/:campaignId`, `/opportunities`, `/opportunities/:campaignId`, `/earnings`, `/insights` (lazy-loaded), `/profile`, `/messages`, `/share-card`, `/turtle`, `/account`, `/auth/x/callback`.
- **Data:**
  - TanStack Query (query dan mutation key seperti `creatorOsMessaging`).
  - **Setiap respons API divalidasi dengan Zod**; bila gagal, muncul error "Failed to parse ...".
- **UI:** Tailwind (memakai `motion-safe:` / `motion-reduce:`), Radix (popover dan lain-lain), Recharts untuk grafik earnings/insights. Three.js ikut ter-bundle.
- **Tipografi dan warna:** Geist Sans + Geist Mono, latar `#f7f7f8`, teks `#171717`, aksen biru, violet dan hijau.
- **Wallet:**
  - Reown AppKit untuk EVM (wagmi), Solana dan TON Connect.
  - Ada `tonconnect-manifest.json`; referensi thirdweb juga ada.
- **Lainnya:**
  - Analitik: PostHog.
  - Chat creator dengan brand: Stream Chat SDK, dengan token dari backend `/creator-os/me/chat-token`. Ada juga jejak Ably untuk realtime.

### Backend (dari bundle)
- **Base URL:** `VITE_API_URL` = `https://gateway.turtle.xyz`. Jadi Creator Wire dibangun di atas **Turtle** (protokol distribusi likuiditas). Sesi yang kedaluwarsa diarahkan ke `/sign-in`.
- **Endpoint "Creator OS":**
  - `/creator-os/me`
  - `/creator-os/me/earnings/posts?campaignId&status`
  - `/creator-os/me/chat`
  - `/creator-os/me/chat-token`
- **Pembayaran:**
  - `/distributor/{id}/payout-wallet`
  - `/turtle/streams/...`, termasuk `merkle_proofs` dan `merkle_proofs/bulk`, artinya **pembayaran bertahap yang diklaim dengan merkle proof on-chain**
  - `/turtle/vaults`, `/turtle/treasury`, `/turtle/organizations`, `/turtle/opportunities/search`
- **Auth:** OAuth "Continue with X" (`/auth/x/callback`), `/auth/user`, `/auth/user/auth-methods`, `/impersonate` (untuk admin).
- **Status payout:** `REQUESTED` → `IN_TRANSIT` → `TRANSFERRED`. Ada juga `failedAt` dan `paidAt`.
- **Copy soal uang:**
  - "On-chain attribution, in every deposit"
  - "Paid from the deal's escrow"
  - "USDC on Base, to your existing wallet"

### Model produk
- **Onboarding:** 3 langkah dengan stepper, `Sign in → Set up → Get paid`.
- **Status creator (internal):** `joined → profile_complete → review_requested → verified | rejected → campaign_ready → rising`.
- **Status creator (copy pemasaran):** "Earned status: Verified → Rising → Partner → OG".
- **Profil:** topik, tarif (`rate_card`, ada CPM) dan "presence". Item onboarding yang belum lengkap mengarah langsung ke kolom yang kurang, misalnya `/profile?rates=1`.
- **Struktur brief campaign:** sangat rinci. Field-nya: `title`, `body`, `deliverable_types`, `posting_window_start`, `deadline`, `key_points`, `must_include_handles`, `must_include_campaign_link`, serta do's dan don'ts.
- **Label perilaku**, misalnya "Volume driver: creators who build their page and send it traffic get this label, and projects bring them more deals."
- **Share card:** kartu untuk mengumumkan "I'm on Wire".

### UI/UX yang terlihat (halaman sign-in)
- Kartu besar terbagi dua: kiri form, kanan "Why creators join".
- Stepper bernomor di atas.
- Chip eyebrow huruf besar ("STEP 1 · SIGN IN", "WHY CREATORS JOIN").
- Kutipan testimoni ("@0xfounder · Verified · OG · 24 campaigns").
- Tiga baris fitur dengan ikon di lingkaran berwarna pastel.
- Latar dot grid, ditambah blob gradasi pastel dan shadow lembut.
- Kesan: rapi dan profesional, tapi polanya generik untuk SaaS (eyebrow, blob, testimoni, tiga fitur ber-ikon). Ini persis pola yang sudah kita buang dari RialFi.

---

## 2. Rally (app.rally.fun)

**Posisi:** platform campaign konten di X. Brand membuat campaign, creator mengirim post, lalu post dinilai AI secara on-chain dan creator mendapat poin atau token.

### Frontend
- **Framework:** Nuxt 3 (Vue 3), dengan chunk Vite.
- **Tipografi dan warna:** Hubot Sans Expanded untuk judul, Host Grotesk untuk teks. Latar gelap `#0d1017`, aksen ungu, maskot burung merpati ilustrasi.
- **Integrasi:**
  - Wallet: Reown AppKit dengan banyak chain EVM.
  - Monitoring dan analitik: PostHog, Sentry, Vercel Analytics, Google Tag Manager.
- **Pembatasan akses:**
  - Geoblock lewat `<meta refresh>` ke `/blocked`.
  - Pemeriksaan AML pada alamat wallet (cache `aml-cache-v1`, 7 hari).
- **Fitur UI:**
  - Asisten AI di dalam app (`/api/agent/conversations/current`).
  - Product tours, surveys dan early-access feature flags (semuanya dari PostHog).

### Backend (route server Nuxt, satu origin `/api/...`)
- **Sesi dan konfigurasi:** `auth/session`, `config/chains`, `config/tokens`, `config/rewards`, `config/feature-flags`.
- **Campaign:** `campaigns/{id}`, `public/campaign-briefs`, `draft-campaigns`, `campaigns/creation-eligibility`, `targeted/campaigns`, `targeted/me/offers`, `targeted/me/presence`.
- **Profil sendiri (`me/*`):** `user`, `onboarding`, `streak`, `referral`, `notifications` (subscribe/read), `transactions`, `wallet-connection`, `wallet-login` (enable/revoke), `link-x/start`, `reward-missions` (+claim), `campaigns-rewards`, `organizations`, `elite-creator-invitations`.
- **Lainnya:** `missions`, `point-types`, `kpi/user`, `inner-circle/card/{handle}`, `telegram/link/*`, `source-videos` (clip video), `resolve-xids`, `users/search`.
- **Scoring on-chain di GenLayer:**
  - Post dinilai oleh "intelligent contract"; validator membaca post dan mencapai konsensus.
  - Ada mode `mock` dan `dev-signer` untuk pengembangan, serta panel admin "Recover failed submission contract".
- **Rumus skor:** `skor = atemporalPoints + temporalPoints`.
  - *Atemporal* = kualitas, dinilai sekali.
  - *Temporal* = engagement yang bertambah seiring waktu.
  - Submission bisa `disqualified` atau `invalidated`.
  - Batas 5 post per mission per periode.
- **Data X:** lewat **Sorsa** (admin memantau "Sorsa usage").
- **Admin:** money/brands, "pay-for-tweet", tier RLP, advent, point-types, shadow scoring (menguji model skor baru tanpa memengaruhi skor asli).

### Model produk
- **Halaman creator:** `/campaigns`, `/campaigns/targeted` (penawaran khusus per creator), `/campaigns/activity`, `/missions`, `/tasks`, `/leaderboards`, `/profile/:me` (+ `/referrals`), `/metrics`, `/elite-creator-invitations`.
- **Halaman brand:** `/brands`, `/campaigns/manage`, `/campaigns/manage/create`.
- **Gamifikasi berat:** `/rewards` dengan **spins, league, advent calendar, arcade** dan history; streak; referral.
- **Inner Circle:** komunitas eksklusif. Daftar lewat sebuah post, lalu post penerimaan terpisah; setiap langkah wajib memakai post baru ("Each Inner Circle step needs its own post").
- **Elite Creator:** lewat undangan.

---

## 3. Nucleus (nucleus.codes)

**Posisi:** reputasi dari aktivitas on-chain dan sosial yang membuka akses ("Get the Access You Deserve"). Brand atau proyek memasang "opportunities" dan user diurutkan berdasarkan reputasi. Saat ini berstatus "IN OPEN BETA", season S3.

### Frontend
- **Framework:** Next.js (App Router, URL ber-trailing slash).
- **Tipografi:** IBM Plex Sans + IBM Plex Mono, Bricolage Grotesque untuk judul.
- **Warna:** latar hampir hitam `#0f0f0f`, teks putih. Tile metrik diberi kode warna: cyan untuk content quality, magenta untuk engagement quality, kuning untuk authenticity, hijau untuk contribution change.
- **Layout:**
  - Sidebar kiri tetap: Home, Opportunities, User Rankings, Holder Rankings, Community Rankings, You.
  - Di bawah sidebar ada kartu "Nucleus S3 Active", tombol "List opportunity" dan "Log in or sign up".
- **Gaya:**
  - Tombol mono huruf besar dengan sudut kotak; tab bergaris.
  - Tekstur gambar dither/noise hitam-putih.
  - Hero dengan tab "Profile / Contribution / Reputation" yang memperagakan scoring tweet.
- **Wallet:** EVM (wagmi), Solana (Phantom, Solflare) dan Bitcoin (Xverse).

### Backend (`api.nucleus.codes/v1`)
- **Statistik dan leaderboard:** `analytics/homepage-stats` (users, signals analysed, opportunities, total rewards), `metrics/category-leaderboard/{onchain|offchain|composite}`.
- **Proyek:** `projects/get_carousels(_types)`, `projects/leaderboard`, `projects/quests/verify`, `projects/quests/status`.
- **Login dan tautan akun:**
  - Login wallet dengan nonce lalu verify (`auth/login/wallet/nonce`, `/verify`); login email dengan OTP.
  - Tautan X, Google, Discord dan email; `auth/verify-community/x` (verifikasi pemilik X Community); tautan bot Telegram.
- **Wallet:** `nonce`, `verify`, `verify-ledger-transaction` (untuk Ledger), `balance`, `collectibles`, `set_mint`.
- **User:** `users/me`, `linked_accounts`, `managed-communities`, `update_settings`, `request-deletion`.

### Model produk
- **Scoring tweet:** hasilnya ditampilkan dengan **kata, bukan angka**: Content quality "High", Engagement quality "Medium", Engagement authenticity "Very High", lalu Contribution change.
- **Peringkat:**
  - Tiga jenis: **User**, **Holder** (kepemilikan token proyek menaikkan "Reputation Multiplier") dan **Community** (X Communities, dengan kolom jumlah anggota).
  - Kategori: Overall, NFTs, DeFi, AI, RWA, Gaming, Memecoins.
  - Selalu dibagi **Onchain vs Offchain**, dua tabel berdampingan.
- **Transparansi waktu:** "Rankings are updated every 12 hours. Last updated: ... | Next update in 03:05:05", lengkap dengan hitung mundur.
- **Opportunities:** daftar dengan filter All / Open / Closed; proyek bisa "List opportunity".

---

## 4. Kaito (kaito.ai), belum diverifikasi live

Cloudflare menolak browser otomatis, dan sengaja tidak saya akali. Isi di bawah ini dari pengetahuan umum saya (sampai pertengahan 2026), jadi perlu dicek ulang dengan membuka situsnya langsung:

- **Yaps:** skor perhatian untuk konten kripto di X. Yang dinilai adalah kualitas dan relevansi, bukan volume.
- **Leaderboard mindshare per proyek:** jendela waktu 24H / 7D / 30D / 3M.
- **Smart Followers:** follow, reply dan engagement dari akun "smart" (graf akun yang dikurasi) bobotnya lebih besar; bot dan engagement farming tidak dihitung.
- **Kaito Connect:** menghubungkan proyek dengan creator.
- **Launchpad:** alokasi berdasarkan Yaps dan stake sKAITO.
- **Perubahan kebijakan X:** pada Januari 2026 X mengumumkan tidak lagi mengizinkan aplikasi yang membayar user untuk posting. Setelah itu Kaito mengumumkan menghentikan Yaps dan leaderboard berinsentif lalu beralih ke model lain. Footer RialFi sudah merujuk kebijakan ini.

---

## 5. Pola yang sama di keempatnya

| Aspek | Creator Wire | Rally | Nucleus | RialFi sekarang |
|---|---|---|---|---|
| Identitas X | OAuth X | Link X (OAuth) | Link X, verifikasi pemilik X Community | Kode verifikasi yang diposting (tanpa OAuth, sesuai blueprint) |
| Wallet | EVM, Solana, TON (Reown) | EVM (Reown) + cek AML | EVM, Solana, BTC | EVM + WalletConnect |
| Penilaian | Review manusia, status Verified | AI on-chain (GenLayer), kualitas + engagement | Kualitas, engagement, authenticity (dalam kata) | 4 gate + 3 AI judge, kualitas 0 sampai 5, engagement, mindshare |
| Uang | Escrow, USDC di Base, merkle stream | Token/poin, reward pool | Rewards dari opportunities | Deposit $RLO, tanpa bayaran per post |
| Retensi | Status ladder, share card | Streak, spins, league, advent, arcade, referral | Season, multiplier holder | Check-in streak, tier |
| Validasi data | Zod di setiap respons | TypeScript | TypeScript | TypeScript |

---

## 6. Yang layak diambil untuk RialFi

1. **Pisahkan skor kualitas dan skor engagement**, seperti pola atemporal/temporal Rally. Kualitas dinilai sekali oleh judge; engagement bertambah selama epoch. Tampilkan keduanya terpisah di hasil post dan di Passport.
2. **Kata di samping angka** seperti Nucleus ("High / Medium / Very High"). Angka tetap ditampilkan, tapi label kata membantu orang awam membaca skornya. Ini sesuai blueprint "Zero Crypto Jargon".
3. **Jadwal pembaruan yang transparan:** "Ranking diperbarui setiap X jam, update berikutnya dalam hh:mm:ss". Sumbernya jam epoch asli dari API.
4. **Ranking Community (X Communities) dan kategori**, seperti Nucleus. Ini cocok dengan konsep "orang yang awalnya personal menjadi terhubung, RialFi wadahnya": peringkat bukan hanya per individu, tapi juga per kelompok yang saling terhubung.
5. **Brief campaign yang lebih tegas**, seperti Creator Wire: key points, handle yang wajib disebut, jendela posting, do's dan don'ts. Ini juga membuat gate "rules kept" lebih mudah dinilai judge.
6. **Status ladder dengan alasan yang jelas**, seperti label "Volume driver" di Creator Wire: label perilaku yang menjelaskan *kenapa* seseorang mendapatkannya.
7. **Validasi Zod di sisi web** untuk setiap respons API, supaya data rusak tidak pernah tampil sebagai angka palsu.
8. **Shadow scoring**, seperti Rally: jalankan versi judge baru berdampingan tanpa memengaruhi skor asli sebelum dirilis.

## 7. Yang sebaiknya tidak ditiru

- **Blob pastel, eyebrow chip, testimoni dan baris tiga fitur ber-ikon** (Creator Wire): pola SaaS generik yang baru saja kita buang.
- **Gamifikasi kasino** (spins, arcade, advent dari Rally): bertentangan dengan kebijakan X Januari 2026 dan dengan prinsip "reputasi, bukan bayaran per post".
- **Tabel kosong tanpa penjelasan** (Nucleus ketika API gagal hanya menulis "No users match your search"): RialFi harus membedakan "belum ada data" dari "gagal memuat".
