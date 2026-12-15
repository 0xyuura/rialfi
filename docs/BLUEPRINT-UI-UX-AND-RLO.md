# RialFi Blueprint Extension: Beginner-First UI/UX, Daily Check-In & `$RLO` Token Mechanics

> **Tujuan dokumen ini:** Melengkapi [rialfi-spec.md](./rialfi-spec.md) dengan desain UI/UX yang berbeda total dari Rally & Nucleus (jauh lebih ramah pemula InfoFi), serta integrasi penuh token **`$RLO`** untuk **Daily Check-In** dan **Submission Konten** tanpa melanggar kebijakan API X Januari 2026.

---

## 1. Filosofi UI/UX: Berbeda dari Rally & Nucleus, Ramah Pemula InfoFi

### Masalah pada Rally & Nucleus bagi Pemula
- **Rally (`app.rally.fun`)**: Terlalu padat menu (20+ route, 2 workspace Creator/Brand bercampur, saldo RLP vs Campaign Points vs Leaderboard Points vs Sorsa Score membingungkan pemula; angka mentah `4.368` → `8,334` terasa seperti kotak hitam).
- **Nucleus (`nucleus.codes`)**: Terlalu banyak tab (9 tab profil, 7 kategori ranking × Onchain/Offchain, banyak status `"Coming Soon"`, dan pengguna tidak pernah tahu aksi apa yang benar-benar menaikkan skor mereka).

### Prinsip Desain Baru RialFi ("Guided Clarity, Zero Crypto Jargon")
1. **Maksimal 4 Menu Utama di Sidebar / Bottom Nav**:
   - `Home` (Pusat Aksi Hari Ini: Daily Check-In, 1 Misi Rekomendasi, Progress Tier)
   - `Campaigns` (Kartu kampanye simpel dengan label tingkat kesulitan: `Pemula`, `Menengah`, `Builder`)
   - `Submit` (Satu tombol utama menonjol untuk tempel link post X / Bluesky / Farcaster / Threads + pratinjau skor sebelum kirim)
   - `Passport` (SBT Reputasi, Perk/Akses yang sudah terbuka, dan Riwayat Skor yang dijelaskan dengan bahasa manusia)
2. **Arah Visual Berbeda (Editorial Light-First + Warm Tactile Contrast)**:
   - Hindari template dark-neon cyberpunk generik ala Web3 lama.
   - Gunakan kanvas terang bersih (*warm alabaster* `#FAF9F6` + mode gelap opsional *deep slate* `#0F1419`), aksen utama *Rialo Cobalt / Electric Teal*, tipografi jelas (*Plus Jakarta Sans* untuk heading + *Inter* untuk body + *JetBrains Mono* khusus angka/alamat), dan kartu berjarak lega dengan maksimum **3 metrik per layar**.
3. **Guided 3-Step Onboarding (Untuk Pemula Pertama Kali)**:
   - **Langkah 1 — Sambungkan Wallet Rialo** (atau social-login smart wallet) → langsung dapat panduan singkat `$RLO`.
   - **Langkah 2 — Tautkan 1 Akun Sosial** (pilih paling mudah: Bluesky/Farcaster 1 klik, atau X lewat 1 kode verifikasi bio tanpa X OAuth reward API).
   - **Langkah 3 — Daily Check-In Pertama + Submit Konten Pertama** dengan *Pre-Flight Checklist* otomatis sebelum transaksi.
4. **Explainer Bahasa Manusia (Anti-Bingung)**:
   - Ganti angka abstrak dengan **Kartu "Kenapa Skormu Segini?"**: tampilkan 4 lampu indikator hijau/kuning/merah untuk 4 Quality Gate, bar sederhana 3 pilar kualitas, dan 1–2 kalimat saran konkret dari panel AI 3 model untuk memperbaiki post berikutnya.
   - Tampilkan **Simulator Dampak**: sebelum submit, pemula melihat sisa kuota harian (`1/2 hari ini`), biaya/deposit `$RLO`, dan estimasi kenaikan progress menuju Tier berikutnya.

### Peta Layar MVP (Hanya 5 Halaman Inti)

| Route | Nama di Nav | Fokus Utama untuk Pemula |
| :--- | :--- | :--- |
| `/` | `Home` | Kartu **Daily Check-In** (1 klik + kalender streak 7 hari), progres menuju Tier SBT berikutnya, dan 1 tombol CTA `"Submit Konten Hari Ini"`. |
| `/campaigns` | `Campaigns` | Daftar kampanye ekosistem Rialo dengan filter sederhana (`Cocok untuk Pemula`, `Akses Terbuka`, `Khusus Tier 3+`), badge jenis benefit (`Allowlist`, `Early Access`, `Builder Grant`). |
| `/campaigns/[slug]` | Detail Kampanye | 3 tab saja (bukan 6): `Ringkasan & Cara Ikut`, `Checklist Penilaian` (rubrik jelas + contoh post bagus), dan `Peringkat`. |
| `/submit` | `Submit` | Wizard 3 langkah: (1) Pilih Platform & Tempel URL, (2) Cek Otomatis (duplikat, tag `@RialoHQ`, preview media), (3) Konfirmasi Submit via `$RLO`. |
| `/passport` | `Passport` | Kartu visual **ReputationPassport SBT**, daftar **AccessGate** yang sudah bisa diklaim sekarang, riwayat submission lengkap dengan alasan 3 model AI, dan tombol `Ajukan Banding` (48 jam). |

---

## 2. Integrasi Token `$RLO`: Daily Check-In & Content Submission

> **Catatan Kepatuhan Kebijakan X (Januari 2026):** Token `$RLO` pada alur ini berfungsi sebagai **anti-spam submission utility, refundable quality deposit, dan ekosistem check-in/streak pass** — **BUKAN** skema *pay-per-tweet* yang menarik data lewat X API untuk membayar posting. Nilai hasil akhir bagi kreator tetap berupa **Poin Reputasi, Mindshare, SBT Tier, dan Akses Ekosistem (`AccessGate`)**.

### 2.1 Mekanisme Daily Check-In (`DailyCheckIn`)

1. **Alur Harian (1× per Hari UTC, `00:00–23:59 UTC`)**:
   - Pengguna menekan tombol **"Check-In Hari Ini"** di halaman `Home` (atau otomatis terhitung saat melakukan submit konten valid hari itu — *Check-In & Submit menyatu agar pemula tidak merasa ribet*).
   - **Dua Mode Check-In**:
     - **Free / Gas-Light Check-In** (untuk pemula tanpa `$RLO`): tanda tangan pesan wallet (off-chain attestation + batch sync) → menambah `+1` hari streak dan `+5` Consistency Points.
     - **Boosted `$RLO` Check-In** (memakai token `$RLO`): menyetor/mengunci micro-fee atau micro-stake `$RLO` (mis. `1 $RLO` per check-in, dapat dikonfigurasi governance; `80%` masuk *Community Consistency Pool* / refund saat mencapai milestone 7 hari, `20%` ke treasury/burn) → membuka **Streak Shield (1× Rest Day per 14 hari)**, `+15` Consistency Points, dan **diskon 50% biaya submit konten** hari itu.
2. **Milestone Streak & Anti-Burnout**:
   - **Hari ke-3**: Badge pemula `Consistent Starter` (`+25` Trust Score sementara).
   - **Hari ke-7**: Refund 100% deposit `$RLO` check-in mingguan (jika mode stake) + `1× Free Submit Voucher`.
   - **Hari ke-14 (1 Epoch penuh)**: Perlindungan penuh terhadap decay inaktivitas ($\delta_{\text{inact}} = 0$) + bonus konsistensi `+5%` pada komponen $R_{\text{trust}}$.
   - **Rest Day Grace**: 1 kali libur dalam 14 hari tidak memutus streak agar tidak menyiksa pengguna kasual.

### 2.2 Submit Konten via Token `$RLO` (`SubmissionFeeEscrow`)

Mengadopsi mekanisme *economic anti-spam* Rally (yang memakai `100 RLP` atau ETH kecil saat submit) dan memperbaikinya dengan model **Quality-Refundable `$RLO` Deposit** agar ramah pemula namun mematikan bot spam:

| Skenario Submission | Biaya / Deposit `$RLO` | Perlakuan Setelah Evaluasi Panel AI 3 Model |
| :--- | :--- | :--- |
| **Submit Pertama (Pemula / Onboarding)** | **Gratis (`0 $RLO`)** untuk 1 submission pertama per akun terverifikasi | Tetap dinilai penuh oleh Panel AI 3 Model agar pemula bisa mencoba tanpa hambatan beli token dulu. |
| **Submit Reguler (Harian ke-1 & ke-2)** | Deposit **`S_fee` `$RLO`** (default: `5 $RLO`, atau `2.5 $RLO` jika sudah Boosted Check-In hari itu) | **Lolos semua 4 Quality Gate ($M_{\text{gate}} \ge 1.0$)**: `80%` `$RLO` dikembalikan (*refund*) ke saldo/wallet kreator + `20%` masuk treasury biaya inferensi AI.<br>**Gagal Gate / AI Slop / Prompt Injection ($M_{\text{gate}} = 0$)**: `100%` deposit hangus (`50%` burn / `50%` treasury + pool reward dispute) sebagai penalti anti-spam.<br>**Ditolak Pra-Cek Duplikat (`cosine >= 0.88`)**: Ditolak **sebelum** transaksi on-chain sehingga `$RLO` kreator tidak terpotong. |
| **Refresh Engagement (1× setelah 72 jam)** | Micro-fee **`1 $RLO`** (atau gratis untuk Tier 3+) | Memicu Rialo TEE snapshot ulang engagement; hanya menambah delta poin positif. |

---

## 3. Tambahan Skema Database (PostgreSQL)

Tambahkan tabel berikut di atas skema dasar dalam [rialfi-spec.md](./rialfi-spec.md):

```sql
CREATE TYPE checkin_mode AS ENUM ('free_sig', 'rlo_boosted', 'auto_via_submit');
CREATE TYPE rlo_tx_type AS ENUM (
    'checkin_deposit', 'checkin_milestone_refund',
    'submission_deposit', 'submission_pass_refund',
    'submission_slop_slash', 'engagement_refresh_fee',
    'dispute_bond', 'dispute_refund'
);

-- 1. Riwayat Daily Check-In per kreator per hari UTC
CREATE TABLE daily_checkins (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id          UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    utc_day             DATE NOT NULL,
    mode                checkin_mode NOT NULL,
    streak_day_count    INTEGER NOT NULL CHECK (streak_day_count >= 1),
    rlo_amount_atto     NUMERIC(38, 0) NOT NULL DEFAULT 0,
    onchain_tx_hash     CHAR(66),
    used_rest_day       BOOLEAN NOT NULL DEFAULT FALSE,
    consistency_points  SMALLINT NOT NULL DEFAULT 5,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (creator_id, utc_day)
);
CREATE INDEX idx_daily_checkins_creator_day ON daily_checkins(creator_id, utc_day DESC);

-- 2. Ringkasan Streak & Kuota Voucher per kreator
CREATE TABLE creator_streaks (
    creator_id              UUID PRIMARY KEY REFERENCES creators(id) ON DELETE CASCADE,
    current_streak          INTEGER NOT NULL DEFAULT 0,
    best_streak             INTEGER NOT NULL DEFAULT 0,
    last_checkin_day        DATE,
    rest_day_available      BOOLEAN NOT NULL DEFAULT TRUE,
    rest_day_used_at        DATE,
    free_submit_vouchers    SMALLINT NOT NULL DEFAULT 1, -- 1 voucher gratis untuk pemula
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Buku besar deposit/refund/slash $RLO untuk audit & rekonsiliasi on-chain
CREATE TABLE rlo_ledger (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id          UUID NOT NULL REFERENCES creators(id),
    submission_id       UUID REFERENCES submissions(id),
    tx_type             rlo_tx_type NOT NULL,
    amount_atto         NUMERIC(38, 0) NOT NULL, -- positif = masuk ke kreator, negatif = keluar/slash
    onchain_tx_hash     CHAR(66),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_rlo_ledger_creator ON rlo_ledger(creator_id, created_at DESC);
```

---

## 4. Tambahan Endpoint API (`Daily Check-In` & `$RLO`)

| Method | Path | Auth | Fungsi | Response Utama |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/v1/checkin/status` | JWT | Cek status check-in hari ini, streak aktif, kalender 7 hari, status Rest Day, dan diskon `$RLO` aktif | `{ checkedInToday: boolean, currentStreak: number, bestStreak: number, restDayAvailable: boolean, todayDiscountPct: number, freeSubmitVouchers: number, calendar7d: Array<{ day: string, status: string }> }` |
| `POST` | `/v1/checkin` | JWT | Eksekusi Daily Check-In (`mode: "free_sig"` atau `"rlo_boosted"` dengan `txHash` on-chain) | `{ utcDay: string, streakDayCount: number, consistencyPoints: number, milestoneUnlocked: string|null }` |
| `POST` | `/v1/submissions/preflight` | JWT | Pra-cek gratis sebelum bayar `$RLO`: cek URL valid, tag `@RialoHQ`, duplikat embedding, kuota harian, dan quote deposit `$RLO` | `{ eligible: boolean, duplicateSimilarity: number, requiresRloDepositAtto: string, usesFreeVoucher: boolean, discountAppliedPct: number, warnings: string[] }` |
| `GET` | `/v1/rlo/ledger` | JWT | Riwayat deposit, refund 80% pass, slash, dan voucher `$RLO` pengguna | `{ items: Array<{ txType: string, amountRlo: string, submissionId: string|null, txHash: string|null, createdAt: string }> }` |

---

## 5. Tambahan Smart Contract di Rialo (`$RLO` Token + `DailyCheckIn` + `SubmissionFeeEscrow`)

Melengkapi 6 kontrak inti di [rialfi-spec.md](./rialfi-spec.md):

### 5.1 `RloToken` (Fungible Token `$RLO` — SPL/Rialo-20 / ERC-20 compatible)
- **Fungsi**: `mint` (dibatasi `MINTER_ROLE` / fixed supply cap saat deploy), `burn(uint256 amount)`, `transfer`, `approve` / `permit` (EIP-2612 style agar pemula cukup 1× transaksi tanpa 2 popup approve+submit!).
- **Catatan UX**: Wajib dukung `permit` / gasless signature approval atau single-tx instruction di Rialo SVM agar pemula tidak bingung dengan transaksi `Approve` terpisah.

### 5.2 `DailyCheckIn`
- **State**: `lastCheckInDay[user] -> uint32`, `streakCount[user] -> uint32`, `stakedCheckInRlo[user] -> uint256`, `checkedInBoostedToday[user][utcDay] -> bool`.
- **Fungsi**:
  - `checkInWithRlo(uint256 stakeAmount)` — validasi `utcDay > lastCheckInDay[msg.sender]`, transfer `$RLO` ke escrow, increment streak (atau pakai 1× Rest Day jika jeda tepat 2 hari dan cooldown 14 hari terpenuhi), aktifkan diskon 50% submit hari itu.
  - `claimWeeklyStreakRefund()` — bila `streakCount % 7 == 0`, kembalikan `80%` (atau `100%` sesuai parameter governance) akumulasi `$RLO` check-in mingguan ke user.
- **Event**: `CheckedIn(address indexed user, uint32 indexed utcDay, uint32 streakCount, uint256 rloAmount)`, `StreakMilestoneClaimed(address indexed user, uint32 streakCount, uint256 refundedRlo)`.

### 5.3 `SubmissionFeeEscrow`
- **State**: `deposits[submissionHash] -> { creator, amount, status (HELD|REFUNDED|SLASHED), createdAt }`, `baseSubmitFeeRlo`, `passRefundBps (8000)`, `slopBurnBps (5000)`.
- **Fungsi**:
  - `depositForSubmission(bytes32 submissionHash, uint256 feeAmount)` — dipanggil saat user submit konten via `$RLO` (otomatis potong 50% jika `DailyCheckIn.checkedInBoostedToday(msg.sender, today) == true`, atau `0` jika memakai voucher pemula).
  - `settleSubmissionDeposit(bytes32 submissionHash, bool passedGates)` — dipanggil oleh `SCORER_ATTESTOR` / Rialo TEE setelah Panel AI 3 Model selesai:
    - Jika `passedGates == true`: kembalikan `80%` `$RLO` ke `creator` dan `20%` ke `treasury` (menutup biaya inferensi AI).
    - Jika `passedGates == false`: bakar (`burn`) `50%` `$RLO` dan kirim `50%` ke `disputeAndTreasuryPool`.
- **Event**: `SubmissionDeposited(bytes32 indexed submissionHash, address indexed creator, uint256 amount)`, `SubmissionSettled(bytes32 indexed submissionHash, bool passedGates, uint256 refundedAmount, uint256 burnedAmount)`.
