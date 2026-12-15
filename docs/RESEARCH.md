# Riset Produk & Rekonstruksi Mekanisme: Rally (`app.rally.fun`) dan Nucleus (`nucleus.codes`)

> **Tanggal observasi:** 15 Desember 2026 (read-only pada sesi login aktif pengguna)
> **Kepatuhan & Privasi:** Seluruh observasi dilakukan secara **read-only** tanpa mutasi state, tanpa transaksi, tanpa klaim, dan tanpa brute-force endpoint. Seluruh data sensitif (cookie, token, header Authorization, email pribadi, kode invite, dan alamat wallet pengguna lengkap) telah disamarkan (`0xe4…03`, `3m…Dh`, `9K…ZC`).
> **Konvensi Label Klaim:**
> - `[TERAMATI]` — Fakta yang terlihat langsung pada UI atau respons Network saat navigasi normal.
> - `[DOKUMENTASI]` — Fakta yang tertulis pada dokumentasi resmi publik (disertai URL sumber).
> - `[DIDUGA]` — Inferensi analitis berdasarkan pola data/perilaku (disertai alasan dan tingkat keyakinan: `tinggi`, `sedang`, atau `rendah`).

---

## 1. Ringkasan Eksekutif

Riset ini membedah dua arsitektur social InfoFi yang saling melengkapi:

1. **Rally (`app.rally.fun`)** adalah protokol kampanye kreator berbasis **evaluasi AI multi-LLM** di atas **GenLayer Intelligent Contracts** dengan penyelesaian reward lintas-chain (GenLayer → zkSync Era → Base/Robinhood Chain via LayerZero dan Merkle claim) `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/technical]`. Nilai utamanya adalah **penilaian kualitas konten per submission** (4 quality gate, 2 metrik kualitas, 6 metrik engagement, kurva distribusi pangkat $\alpha \in \{1, 3, 8\}$, dan external multiplier seperti Sorsa) `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/scoring-system]`.
2. **Nucleus (`nucleus.codes`)** adalah lapisan **reputasi & distribusi akses** yang memisahkan skor **On-Chain** dan **Off-Chain** ke dalam 7 tier berbasis persentil (`Tier 7 Unknown` sampai `Tier 1 Singularity`), diperkuat oleh **Holder Rankings** pasca-mint 7 hari (dengan penalti jual-cepat hingga `-100 pp`, bonus akumulasi asimtotik mendekati `+90 pp`, dan decay harian `-2 pp/hari` menuju `0%`) `[TERAMATI]`. Nilai utamanya adalah **membuka akses** (whitelist terjamin, alokasi kampanye berbasis reputasi tanpa wajib posting, serta pengganda kampanye) `[TERAMATI]`.

**Temuan validasi kunci pada riwayat akun pengguna:**
- Pada **Rally**, rumus pangkat distribusi $S = Q^{\alpha} \times 100$ dengan kurva Default ($\alpha = 3$) cocok hampir sempurna dengan leaderboard pengguna di *Wizard of Coin* ($4.368^3 \times 100 = 8{,}333.89$ vs `8,334`, selisih `-0.0013%`) dan *GenLayer 한국어 캠페인* ($4.470^3 \times 100 = 8{,}931.46$ vs `8,931`, selisih `+0.0052%`), serta payout Merkle cocok persis terhadap net pool setelah potongan fee 15% ($425 \times 1.7219637\% = 7.318346\text{ USDC}$ vs `7.3183 USDC`) `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/scoring-system]`.
- Pada **Nucleus**, kurva penalti/bonus retensi Holder Rankings cocok eksak (`0.0000` error di 5 titik) dengan fungsi piecewise kuadratik-linear, dan kurva akumulasi ekstra NFT cocok hingga `RMSE = 0.00375 pp` di seluruh 6 titik acuan menggunakan fungsi log-Hill berbasis $\log_2(1+x)^{1.563}$ `[TERAMATI]` `[DIDUGA: keyakinan tinggi]`.
- Kebijakan API X sejak **Januari 2026** melarang aplikasi terhubung API X memberi imbalan finansial untuk aktivitas posting `[DOKUMENTASI: https://decrypt.co/]` (diumumkan Head of Product X, Nikita Bier). Karena itu, **RialFi** harus mengambil mesin penilaian AI yang ketat ala Rally dan arsitektur reputasi-pembuka-akses ala Nucleus, namun memutus ketergantungan pada API X untuk pemberian reward langsung.

---

## 2. Rally (`app.rally.fun`): Mekanisme Lengkap

### 2.1 Peta Produk (Route, Fungsi, dan State UI)

Rally membagi navigasi atas dua workspace (`Creator` dan `Brand`), bar navigasi bawah (`Explore`, `Rewards`, `Create campaign`, `Manage campaigns`, `More`), drawer `More` (*Earn*, *Launch*, *Community*, *You*), dan asisten AI mengambang *Wingston* `[TERAMATI]`.

| Route | Fungsi Halaman | State UI, Filter, dan Badge Teramati |
| :--- | :--- | :--- |
| `/` → `/campaigns` | Direktori kampanye aktif & berakhir (`14 live now`, `Ended · 454`) `[TERAMATI]` | Tab `Explore` / `For you` / `Saved`; filter `Access`, `Statuses`, `Sort`, chip `Network` (`Base`, `GenLayer Rally Testnet`), chip `Token` (`USDC`, `RLP`); tampilan `Cards`/`List`; badge `Top N`, `N missions`, `Submitted`, `Finished`, countdown `[TERAMATI]` |
| `/campaigns/[address]` | Halaman misi kampanye & input submission `[TERAMATI]` | Stepper `Brief` → `Post` → `Submit`/`In review` → `Results`; tab `Mission`, `Briefing`, `Tasks`, `Leaderboard`; state `Joined`, input URL post X, pemilih biaya submit, kartu `Post scored` + tombol `View points breakdown` `[TERAMATI]` |
| `/campaigns/[address]/briefing` | Panduan brand, Knowledge Base, rubrik, aturan, dan kelayakan `[TERAMATI]` | Ambang `Must pass` (mis. `80%`/`60%`), indikator kurva reward 3-opsi, daftar aturan anti-spam, pill `Who can join` (`250+ Followers`, `Open`/`Elite`, `New only`, `Verified only`, `Disqualification`) `[TERAMATI]` |
| `/campaigns/[address]/tasks` | Tugas bonus spesifik kampanye `[TERAMATI]` | Filter `Live tasks`, `See earned tasks`, badge `Earned`, empty state `All done here` `[TERAMATI]` |
| `/campaigns/[address]/leaderboard` | Peringkat kampanye & estimasi/realisasi payout `[TERAMATI]` | Label `Ranking so far` / `Final ranking`, `Top N paid`, baris kreator yang bisa diperluas untuk detail per submission, penanda potongan referral `-10%`, sticky card `Your position` (`Not on the board yet` atau jarak poin ke rank atas) `[TERAMATI]` |
| `/activity` | Dasbor aktivitas kreator `[TERAMATI]` | Bar ringkasan (`Earned`, `Still scoring`, `Nothing to fix`); tab `Campaigns`, `Submissions` (`54`, state `Scored`/`Duplicate`), `Posts` (kartu `0–500` pts + alasan gagal pada `0 pts`), `On-chain` (`Sent`/`Failed` + link explorer) `[TERAMATI]` |
| `/rewards` & `/rewards/history` | Streak harian, Holder tier, payout, dan buku besar RLP `[TERAMATI]` | Tab `Streak` (check-in 7 hari `+25 RLP`, jejak hadiah 30 hari di hari ke-3/7/14/21/30, `Rally Spins Beta`, `Streak leaders`) & `Earnings` (`To claim` empty state `Nothing`, ledger klaim); filter kategori ledger (`Campaigns`, `Bonuses`, `Streak`, `Custom tasks`, `Spins`); bar `Holder tier` (`Bronze` → `Silver` dst.) `[TERAMATI]` |
| `/tasks` | Tugas global & milestone `Wingston's flight club` `[TERAMATI]` | Tab `All tasks`, `Custom tasks` (`Follow`/`Verify`, `+100 RLP`), `Rally milestones` (`Before launch` vs `In progress`) `[TERAMATI]` |
| `/staking` | Staking NFT Wingston di Ethereum untuk RLP harian `[TERAMATI]` | Tab `Overview`, `In wallet` (`Connect your wallet`), `Staked` (empty state `Nothing staked`, timestamp last indexed, proyeksi harian/mingguan/bulanan), `Activity` (`No activity yet`) `[TERAMATI]` |
| `/leaderboards` | Peringkat global & event `[TERAMATI]` | Tab `Weekly` (7d), `Monthly` (30d), `Events` (empty state `No events right now`), pencarian kreator, paginasi 25 baris `[TERAMATI]` |
| `/campaigns/manage` & `/create` | Panel brand & pembuat kampanye `[TERAMATI]` | Opsi `Open to all · Permissionless` (`15% pool fee`) vs `Soon · Premium · Targeted` (`Coming soon`) `[TERAMATI]` |
| `/communities`, `/elite-creator-invitations` | Direktori komunitas & undangan/aplikasi Elite Creator `[TERAMATI]` | Tab `All`/`Joined`, status aplikasi (`You applied · Waiting for the brand to decide`) `[TERAMATI]` |
| `/profile/[username]` & `/account` | Profil publik & pengaturan koneksi (4/4: X, Wallet, Creator profile, Telegram) `[TERAMATI]` | Statistik (`Followers`, `Impressions`, `Sorsa score`), `Medals 3/5`, `Brand badges`, link referral `/r/…`, status bot Telegram Wingston, daftar wallet tersamarkan `[TERAMATI]` |

*(Catatan: sub-halaman `/rewards/spins` dan `/rewards/advent` terlihat tautannya dari `/rewards`, namun tidak dirender penuh karena timeout navigasi browser saat sesi observasi `[TERAMATI]`.)*

### 2.2 Riwayat Akun Pengguna di Rally

**Ringkasan Akun Teramati `[TERAMATI]`:**
- Wallet login/reward tersamarkan: `0xe4…03` (1 wallet terhubung); akun X terverifikasi (`6,684` followers, `601.35K` profile impressions, **Sorsa Score `811.8282`** / tampil `812`, **Sorsa Boost `2.50×`**).
- Saldo RLP: `3,730 RLP` spendable | `5,278.73 RLP` total earned (`Campaigns 4,829`, `Bonuses 200`, `Streak 100`, `Custom tasks 100`, `Spins 50`). Holder Tier: `Bronze` (rata-rata 30 hari `3,769 RLP`, butuh `1,231 RLP` lagi menuju `Silver` pada `5,000 RLP`).
- Total reward token terkumpul di `/rewards?tab=earnings`: `294.6564 USDC` (10 kampanye berbayar), `4.6561 USDG` (2 kampanye), `3,631.0369 RLS`, `590 GLP`, `4,747.34 RLP` kampanye; total `54` submission (`0` still scoring, `0` to fix).

| Tanggal | Aksi / Kampanye / Misi | Perubahan Skor / Poin & Breakdown | Rank Sebelum → Sesudah | Catatan / Status / Reward |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-15 | Custom Task: Follow GenLayer di X `[TERAMATI]` | `+100 RLP` | N/A | Terverifikasi & dikreditkan |
| 2026-12-12 | On-chain: `claimMerkleRewards` (Base) `[TERAMATI]` | Share `1.72196%` dari net pool `425 USDC` | Final `#39` | `SUCCESS` — klaim `7.3183 USDC` (*Wizard of Coin*) |
| 2026-12-09 | Daily streak check-in `[TERAMATI]` | `+25 RLP` | N/A | Bonus streak harian |
| 2026-12-08 | Submission: *Wizard of Coin* (Mission 0) `[TERAMATI]` | `0 → 437` post pts (`4.368` raw) → **`8,334` LB pts**. Gates `8/8` (`2/2` × 4); EP `4/5`, TQ `5/5`, QR `2/5`; `83` RT, `129` Like, `47` Reply, `23` BM, `5,099` Impr, Eng Score `1.2`, Sorsa `2.50×` | N/A → Final `#39` (Top 18%; Top 50 paid; selisih `156` pts dari `#38`) | Dibayar & diklaim `7.3183 USDC` |
| 2026-12-04 | Submission: *GenLayer 한국어 캠페인* (Mission 0) `[TERAMATI]` | `0 → 447` post pts (`~4.47` raw) → **`8,931` LB pts**. Gates `8/8` (`2/2` × 4); EP `5/5`, TQ `5/5`, QR `5/5`; `18` RT, `72` Like, `34` Reply, `0` BM, `4,030` Impr, Eng Score `0.95`, Sorsa `2.50×` | N/A → Final `#31` (Top 14%; Top 25 paid; selisih `36` pts dari `#30`) | Selesai (`0 USDC`, di luar cutoff Top 25) |
| 2026-12-04 | Daily streak check-in `[TERAMATI]` | `+25 RLP` | N/A | Rest day digunakan pada tanggal ini |
| 2026-12-03 | On-chain: `claimMerkleRewards` (Base) `[TERAMATI]` | Klaim Merkle kampanye sebelumnya | N/A | `SUCCESS` |
| 2026-11-30 | Submission: *2Factor: Kelly Optimized Leverage* + Streak `[TERAMATI]` | `0 → 300` post pts (`3.0`); `+25 RLP` streak | N/A | Paid & claimed `4.6647 USDC` |
| 2026-11-29 | On-chain: `bridge_user_to_chain` ×2 (GenLayer) & `claimMerkleRewards` ×7 (Ethereum) `[TERAMATI]` | Sinkronisasi identitas & percobaan klaim | N/A | Bridge `SUCCESS` (×2); klaim Ethereum `FAILED` (×7) |
| 2026-11-27 | Rally Spins + Streak + Submission *GEN Tokenomics in 7 Things* `[TERAMATI]` | `+50 RLP` (Spins), `+25 RLP` (Streak), `0 → 393` post pts (`3.9`) | N/A | *GEN Tokenomics*: `0 USDC`; Base Merkle claim `SUCCESS` |
| 2026-11-24 → 26 | Submission ×2: *Send your first private payment on Rayls Enygma* (Thread & Clip) `[TERAMATI]` | `0 → 390` pts (`3.9`) & `0 → 428` pts (`4.3`) | N/A | Paid gabungan: `3,631.0369 RLS` |
| 2026-11-21 → 22 | On-chain: `claimMerkleRewards` (Base & Robinhood Chain) `[TERAMATI]` | Klaim Merkle lintas-chain | N/A | `SUCCESS` pada kedua chain |
| ~Nov 2026 (2–3 mgg sebelumnya) | 14 submission di *Oku*, *GenLayer x Arbitrum*, *Pre-Mainnet Staking*, *GEN Tokenomics I* (termasuk 1 `Duplicate` & 1 `Failed: Content Alignment`), *Justice Needs an Upgrade*, *Greyboxing*, *2Factor Live on Base* `[TERAMATI]` | Rentang skor `0.0` (`0` pts gagal/duplikat) hingga `4.9` (`493` pts) | N/A (tidak disimpan sebagai histori delta rank di UI) | Payout terverifikasi: `1.2886 USDG` (*Oku*), `16.3575 USDC` (*Arbitrum*), `18.7576 USDC` (*Pre-Mainnet*), `9.4275 USDC` (*2Factor Base*) |
| 2026-06-12 → 10-28 | Kampanye awal & Welcome bonus (`+200 RLP`) `[TERAMATI]` | Kredit RLP historis `33.93` s.d. `1,140.77 RLP` per periode | N/A | Payout historis: `590 GLP`, `3.3675 USDG`, serta `18.71`, `19.00`, `89.29`, `78.68`, `32.45 USDC` |

### 2.3 Struktur Kampanye, Misi, dan Rubrik AI Scoring

1. **Struktur Kampanye & Misi**:
   - Satu kampanye dikelola sebagai **Intelligent Contract** (`CampaignIC.py`) di GenLayer dan kontrak distribusi/escrow di chain target (`Base`, `zkSync Era`, `Robinhood Chain`, atau `GenLayer Rally Testnet` untuk kampanye RLP) `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/technical]`.
   - Satu kampanye dapat memuat 1 atau lebih misi (`GET /api/missions`), dengan tipe konten standar (`post`, `quote`, `thread`, `longform` dengan `evaluateTweetText: true`) maupun misi **Clipping** video (`sourceVideoUrl` MP4, durasi 30–90 detik, verifikasi video otomatis tanpa menilai teks tweet) `[TERAMATI]`.
   - Kreator boleh mengirim beberapa post per periode; untuk kampanye tertentu di UI teramati hanya skor terbaik yang dihitung di leaderboard, sementara dokumentasi mencatat akumulasi poin per periode serta fitur **Refresh Engagement** (pembaruan engagement pada periode berikutnya hanya menambah selisih positif $\max(0, Q_{\text{current}} - Q_{\text{baseline}})$, sedangkan skor kualitas awal tetap dikunci) `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/scoring-system]`.
   - Biaya submit bersifat fleksibel per kampanye: `0 RLP` (gratis pada kampanye USDC sponsor) atau `100 RLP` / `0.0009 ETH (~$1.20)` di Base pada kampanye RLP permissionless, dengan pengembalian hak submit gratis bila skor 0 `[TERAMATI]`.

2. **Rubrik AI Scoring (12 Metrik dalam 3 Kategori)** `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/scoring-system]`:
   - **Kategori A — Quality Gates (4 metrik, skala `0–2` per gate; `0` = gagal/diskualifikasi, `1–2` = lolos dengan rating kualitas):**
     1. *Content Alignment* (`G1`, ambang UI contoh `80%`): kesesuaian pesan, terminologi, dan konsistensi brand.
     2. *Information Accuracy* (`G2`, ambang UI contoh `80%`): kebenaran faktual terhadap *Knowledge Base* kampanye.
     3. *Campaign Compliance* (`G3`, ambang UI contoh `60%`): kepatuhan hashtag/mention, format, dan larangan gaya.
     4. *Originality & Authenticity* (`G4`, ambang UI contoh `60%`): **dievaluasi paling awal saat submit** menggunakan *vector similarity* terhadap seluruh submission sebelumnya; jika gagal, submission ditolak sebelum analisis LLM penuh berjalan (kecuali bobot gate diset `0`).
   - **Kategori B — Quality Metrics (2 metrik, skala `0–5`):**
     5. *Engagement Potential* (`EP`): kualitas hook, CTA, struktur, dan potensi diskusi.
     6. *Technical Quality* (`TQ`): tata bahasa, format, dan optimasi platform (catatan resmi: **gambar tidak ikut dievaluasi AI**, fokus pada teks `[DOKUMENTASI: https://docs.rally.fun/scoring-system]`).
   - **Kategori C — Engagement Metrics (6 metrik dinamis):**
     7. *Retweets* (`RT`, $\log(RT+1)$), 8. *Likes* (`LK`, $\log(LK+1)$), 9. *Replies* (`RP`, $\log(RP+1)$), 10. *Quality of Replies* (`QR`, skor AI `0–1` di docs / tampil `1–5` di UI breakdown), 11. *Followers of Repliers* (`FR`, $\log(FR+1)$), 12. *Impressions* (`IM`, $\log(IM+1)$). UI juga menampilkan `Bookmarks` dan `Quotes` pada kartu breakdown `[TERAMATI]`. Untuk thread multi-tweet, digunakan **nilai puncak (peak)** dari tweet terbaik pada thread untuk masing-masing metrik `[DOKUMENTASI: https://docs.rally.fun/scoring-system]`.
   - **Bobot per Metrik (`W[i] ∈ [0, 1]`)**: Setiap kampanye mengatur vektor bobot 12 metrik; `0.0` menonaktifkan metrik (dan menonaktifkan diskualifikasi jika itu gate), `1.0` bobot penuh `[DOKUMENTASI: https://docs.rally.fun/scoring-system]`.
   - **Sorsa Boost & External Multiplier API**:
     - Profil pengguna menampilkan **Sorsa Score** (`811.8282` — metrik grafik sosial X dari Sorsa/eks-TweetScout skala `0–1000` berbasis siapa yang mem-follow akun tersebut) yang memetakan **Sorsa Boost `2.50×`** `[TERAMATI]` `[DOKUMENTASI: https://sorsa.io]`.
     - Rally menyediakan **External Multiplier API** (`POST` payload `{"xId": "..."}` → respons `{"multiplier": "1.25"}`, timeout 5 detik, 4xx selain 401/403/429 → skor 0 dan skip LLM, 5xx/429 → retry, JSON rusak → fail-open `1.0`) `[DOKUMENTASI: https://docs.rally.fun/technical/external-multiplier-api]`.

### 2.4 Konsensus Multi-LLM di GenLayer & Penanganan Ketidaksepakatan Validator

- **Eksekusi Intelligent Contract**: Setiap `submit_tweet` di GenLayer Rally Testnet (`chainId: 61899`) otomatis memicu transaksi `analyze_submission` (`triggeredTxs`) `[TERAMATI]`.
- **Optimistic Democracy**: Satu validator dipilih acak (berbobot stake) sebagai **Leader** untuk menjalankan `CampaignIC.py` di **GenVM** (mengambil data web/post dan memanggil LLM) lalu mengusulkan hasil/receipt. Komite validator lain memverifikasi proposal Leader secara independen dengan voting *commit-reveal* `[DOKUMENTASI: https://docs.genlayer.com/]`.
- **Equivalence Principle**: Karena keluaran LLM bersifat non-deterministik, kontrak mendefinisikan aturan kesetaraan semantik/numerik. Khusus Rally, dokumentasi teknis menyebut **toleransi varians maksimum 2 poin antar validator** (`Maximum 2-point variance allowed between validators`) untuk menyepakati skor `[DOKUMENTASI: https://docs.rally.fun/scoring-system]`.
- **Jika Validator Tidak Sepakat / Terjadi Banding**:
  - Jika komite tidak menyetujui proposal Leader atau peserta mengajukan **Validator Appeal** dalam jendela finalitas dengan menyetor bond (`appeal charge`), protokol membentuk komite banding baru yang lebih besar (mis. tambahan $N+2$ validator baru yang belum ikut di ronde awal, skala 5 → 11 → 23 dst.) `[DOKUMENTASI: https://docs.genlayer.com/]`.
  - Komite baru meninjau ulang proposal dan jejak penalaran GenVM; jika mayoritas membalik keputusan awal, transaksi dikembalikan untuk komputasi ulang dengan Leader baru dan appellant mendapat imbalan bond, sementara jika banding gagal, bond appellant disita untuk validator mayoritas `[DOKUMENTASI: https://docs.genlayer.com/]`.
  - **Kesenjangan UI**: Di `app.rally.fun`, tidak ada tampilan suara per validator, nama model LLM yang dipakai, maupun halaman khusus Appeal on-chain; UI hanya menyediakan tombol `Report an issue` di modal breakdown (terhubung ke endpoint `GET /api/submissions/{id}/flag`) `[TERAMATI]`.

### 2.5 Pembagian Reward, Referral, Eligibility, Anti-Spam, dan Staking

- **Fee Protokol & Pool**: Rally memotong **15% pool fee** dari gross pool (terverifikasi: `500 USDC` gross → `425 USDC` net pool di *Wizard of Coin*) `[TERAMATI]`.
- **Kurva Distribusi**: Tiga opsi yang dipilih brand (`Balanced`: $\alpha = 1.0$, ~25% ke Top 10%; `Default`: $\alpha = 3.0$, ~90% ke Top 10%; `Extreme`: $\alpha = 8.0$, ~99% ke Top 10%), dikombinasikan dengan batas pemenang (`Top 20/25/50/100`) `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/scoring-system]`.
- **Referral Split**: Referrer menerima **10% dari Campaign Points** (dan proporsi payout) kreator yang dirujuk, **dipotong dari poin kreator yang dirujuk saat distribusi** dan **hanya berlaku jika referrer juga aktif berpartisipasi pada periode kampanye yang sama** `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/referral-system]`. Di profil juga ada insentif `200 RLP per active invite` `[TERAMATI]`.
- **Klaim & Presisi**: Skor disimpan dalam satuan *atto* ($\times 10^{18}$, terlihat field `shareAtto` dan `proof[]` pada `/api/me/campaigns-rewards`). RLP dikreditkan otomatis off-chain ke saldo akun; token ERC-20 (`USDC`, `USDG`, `RLS`) diklaim on-chain melalui `claimMerkleRewards` `[TERAMATI]`.
- **Eligibility & Anti-Spam**: Filter per kampanye meliputi minimum follower (mis. `250+`), status `Verified only`, `New only` (menolak post lama), `Open` vs `Elite Creator`, dan `Disqualification: On`. Mekanisme anti-spam mencakup deteksi duplikat via vector similarity (`0.0 Duplicate`), larangan AI slop/awalan `@mention`/`#hashtag`, penalti `0 pts` jika gagal salah satu dari 4 gate, dan biaya submit anti-spam pada kampanye permissionless `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/scoring-system]`.
- **NFT Staking (Wingston)**: Escrow non-kustodial di Ethereum Mainnet (`NFTStaking` UUPS proxy, selalu bisa unstake meski pause). Rate: $\text{daily RLP} = \text{base rate } (10) \times \text{tier multiplier}$ (`Common 1×`, `Rare 1.5×`, `Epic 2×`, `Legendary 3×`) dengan aturan *full UTC day* (`00:00–24:00 UTC`) `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/staking]`.

### 2.6 Arsitektur On-Chain Rally (Kontrak Publik, Fungsi, dan Alur Dana)

**Alur Pesan & Dana Lintas-Chain `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/technical]`:**
1. Brand menyetor pool token ERC-20 ke kontrak kampanye/escrow di chain target (Base / zkSync Era / Robinhood Chain), dipotong 15% ke `Treasury`.
2. Kreator memanggil `submit_tweet` di **GenLayer Rally Testnet** (`chainId: 61899`) → memicu `analyze_submission` pada `CampaignIC.py` → hasil konsensus dan distribusi periode dicatat ke `BridgeSender.py`.
3. Off-chain Bridge Service mengirim pesan dari `BridgeSender.py` ke `BridgeForwarder.sol` di **zkSync Era** (hub routing).
4. `BridgeForwarder.sol` mengeksekusi lokal (jika target zkSync) atau meneruskan via **LayerZero** ke `BridgeReceiver.sol` di **Base** / chain target.
5. Setelah Merkle root periode terpublikasi di kontrak distribusi kampanye, kreator memanggil `claimMerkleRewards` dengan `shareAtto` dan `proof[]` untuk menarik ERC-20 langsung ke wallet.

**Daftar Alamat Kontrak Publik Terverifikasi `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/technical/contract-addresses]`:**

| Chain (Chain ID) | Kontrak | Alamat Publik | Status & Fungsi Publik Teramati di Explorer |
| :--- | :--- | :--- | :--- |
| Ethereum (`1`) | `NFTStaking` (EIP-1967 Proxy → Impl `0xB00B…5E39`) | `0xa1912ADc32431Ab8A9Ff108629b962B6299b7052` | Verified di Eth Blockscout `[TERAMATI]`. Fungsi: `stake(string,uint256[])`, `unstake(uint256[])`, `unstakeTo(address,uint256[])`, `updateXId(string,uint256[])`, `emergencyUnstake(uint256[])`, `stakedTokensOf(address)`, `stakeOf(uint256)`. Event: `Staked`, `Unstaked`, `XIdUpdated`. |
| Ethereum (`1`) | `Wingston` NFT (`ERC721SeaDropCloneable`) | `0x5510CD555B0AE386B420421a7aD98c6785499983` | Verified (EIP-1167 clone → `0x09a2…Dd6A`) `[TERAMATI]`. ERC721-C dengan `getTransferValidator()`, `mintSeaDrop`, `setApprovalForAll`. |
| Base (`8453`) | `CampaignFactory` | `0x9dff846fd91f5b8d45bff9c6016483e3a7c72699` | Tercatat di docs resmi; ABI tidak terverifikasi di Sourcify/Routescan `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/technical/contract-addresses]`. |
| Base (`8453`) | `XID` | `0x45b35d22ade2b0456128f6602ad935cb5fda4501` | Registry identitas X ↔ wallet `[DOKUMENTASI: https://docs.rally.fun/technical]`. |
| Base (`8453`) | `Treasury` (EIP-1967 Proxy → Impl `0x73b4…C917`) | `0xe9f3778b407e316074484bacf35c17f2a5058da9` | Proxy terdeteksi di Sourcify (`Upgraded(address)`) `[TERAMATI]`. |
| Base (`8453`) | `BridgeReceiver` | `0xa1912adc32431ab8a9ff108629b962b6299b7052` | Penerima pesan LayerZero (berbagi alamat CREATE2 dengan `NFTStaking` Ethereum, kontrak berbeda) `[DOKUMENTASI: https://docs.rally.fun/technical/contract-addresses]`. |
| Base (`8453`) | Merkle Distributor (*Wizard of Coin* / *2Factor*) | `0x014dd9eaCb2e1B7355Ed3faf3562dA5611e2929d`, `0x18be35Feeb06E1Ac758A400519eDdd94C623a626` | Dipanggil melalui `claimMerkleRewards` teramati di `/activity?tab=onchain` `[TERAMATI]`. |
| zkSync Era (`324`) | `CampaignFactory`, `XID`, `Treasury`, `BridgeReceiver` | `0x36c4…3dd9`, `0xe9f3…8da9`, `0x30f0…1531`, `0xead8…1790` | Hub routing lintas-chain `[DOKUMENTASI: https://docs.rally.fun/technical/contract-addresses]`. |
| Robinhood (`4663`) | `CampaignFactory`, `XID`, `Treasury`, `BridgeReceiver` | `0x3f45…a816`, `0x2d51…029b`, `0xae2a…3057`, `0xfe54…a753` | Deployment paralel; `claimMerkleRewards` teramati sukses di chain ini `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/technical/contract-addresses]`. |
| GenLayer Testnet (`61899`) | Intelligent Contracts Kampanye (contoh) | `0x76ec…13aC`, `0x6D18…957b`, `0x8d25…6176`, `0x9A39…607E` | Menjalankan `submit_tweet`, `analyze_submission`, `bridge_user_to_chain` `[TERAMATI]`. |

---

## 3. Nucleus (`nucleus.codes`): Mekanisme Lengkap

### 3.1 Peta Produk (Route, Fungsi, dan State UI)

Nucleus (`IN OPEN BETA`, backend `https://api.nucleus.codes`) mengorganisasi produknya dalam 6 rute utama dan 9 tab profil pribadi (`/you/`) `[TERAMATI]`. Tidak ada halaman dokumentasi/GitBook/FAQ publik yang ditautkan dari UI `[TERAMATI]`.

| Route | Fungsi Halaman | State UI, Filter, dan Badge Teramati |
| :--- | :--- | :--- |
| `/` | Landing page & preview ranking | Counter platform, carousel Opportunities, preview User Rankings (6 tab: NFTs/DeFI/AI × Onchain/Offchain) `[TERAMATI]` |
| `/opportunities/` | Katalog kampanye native & partner | Carousel `Main`, search, filter `all`/`open`/`closed`, toggle grid/list, `Load More`, badge `Open`/`Closed`/`Finalised`, tipe kampanye, eligibility cutoff `[TERAMATI]` |
| `/opportunities/<slug>/` | Detail kampanye (diinspeksi: `amadeus`, `acurast`, `cyberthrone`, `nucleuscodes-s3`) | Badge `Enrolled` + `Change Wallet`, modal `View Your Rewards` (hasil eligibility + wallet reward), `Reputation Leaderboard` (refresh harian `09:00 UTC`) dan/atau `Contribution Leaderboard` (tracking ~24 jam, mindshare %, multiplier), baris pinned `"Your Rank"`, sub-tab `Your Contribution` (tabel post terlacak + input `Paste Link` manual, atau lock state `ENROLLMENT REQUIRED`), `Scoring Logic`, `About Rewards`, `Content Creator Kit` `[TERAMATI]` |
| `/user-ranking/` | Peringkat pengguna global (refresh tiap 12 jam, `02:30`/`14:30 UTC`) | 7 kategori (`Overall`, `NFTs`, `DeFI`, `AI`, `RWA`, `GAMING`, `MEMECOINS`), dual tabel berdampingan `Onchain` & `Offchain`, pinned row `"You"`; `Offchain` untuk 5 kategori non-Overall/non-NFTs masih berstatus `"Coming Soon"`, kategori tak terperingkat tampil `-` `[TERAMATI]` |
| `/holder-rankings/` & `/<slug>/` | Pelacakan retensi & akumulasi NFT 7 hari pasca-mint | Filter `Only my projects`, bagian `Upcoming`/`Live`/`Completed`, countdown update harian `08:00 UTC`, rentang `−100 to +100 pts`, modal `"How calculations work"`, panel `Your Reputation Impact` (`No eligible activity` bila tidak terlibat) `[TERAMATI]` |
| `/community-ranking/` & `/<handle>/` | Peringkat komunitas X (Onchain & Offchain) | 7 kategori sama dengan user ranking, jumlah anggota (mis. `1,003`), leaderboard anggota dapat diurutkan (`Overall`, `Onchain`, `Offchain`) `[TERAMATI]` |
| `/you/?tab=<tab>` | Dasbor akun 9 tab (`overview`, `analytics`, `opportunities`, `holder_rankings`, `badges`, `referrals`, `accounts`, `community`, `notifications`) | `$AURA` balance, 3 kartu Tier/Percentile (`Overall`, `On-Chain`, `Off-Chain`), checklist koneksi akun, analitik 206 tweet & 15 narasi + net worth wallet/NFT, link referral (`0 / 1000 used`), manajer wallet multi-chain (`EVM`/`SOL`/`BTC`, maks 10/chain + flag `MINT`), Primary Community `[TERAMATI]` |

### 3.2 Riwayat Akun Pengguna di Nucleus

**Snapshot Profil & Skor Teramati (15 Des 2026) `[TERAMATI]`:**
- Bergabung `30 Mei 2026`; koneksi aktif: X (terverifikasi), Email (disamarkan), Google, 1 wallet EVM (`0xe4…03`, primary `MINT`), 2 wallet Solana (`3m…Dh` primary `MINT`, `9K…ZC` non-mint). Discord, Telegram, dan Bitcoin belum terhubung (`profileConnections: 3/5`).
- **Tiers & Percentiles**:
  - **Overall**: **Tier 3 — Core**, persentil **`83.97`** (`Top 25%`, next: `Nexus · Tier 2`).
  - **On-Chain**: **Tier 6 — Fragment**, persentil **`21.14`** (`Top 90%`, rank `9,261 / 11,460`; NFTs `4,032 / 8,264`; DeFI `7,600 / 9,245`; AI/RWA/Gaming/Memecoins unranked). Portofolio terdeteksi: `$1.998` token (`$1.57` native, `$0.16` stable, `$0.26` altcoin) + `$16.675` NFT (3 koleksi di EVM).
  - **Off-Chain**: **Tier 2 — Nexus**, persentil **`90.2`** (`Top 10%`, rank `1,152 / 11,689`; NFTs `2,428 / 10,087`). Analitik X: `206` tweet dianalisis dalam `40` run ke `15` kategori narasi (Top 5: `nfts` 15% / weight `28.4663`, `defi` 12% / `22.2474`, `airdrops-incentives` 12% / `21.5389`, `infrastructure` 10% / `18.4464`, `ai-crypto` 10% / `18.2139`); Health & Viability: Account `High`, Engagement `High`.
- **Referral & `$AURA`**: `$AURA = 0`; `Total Score = 56.00` (`Own Score = 56.00`, `Network Score = 0.00`, `TOP 44%`), `0 / 1000` invite terpakai; Holder Rankings Balance `0.000000000 pp`; Badges: `Twitter` (`+10 pts`), `Indonesia` (`0 pts`).

| Tanggal (UTC) | Aksi / Kampanye / Event | Perubahan Skor / Poin & Breakdown | Rank Sebelum → Sesudah | Catatan / Status |
| :--- | :--- | :--- | :--- | :--- |
| 2026-05-30 | Pembuatan akun & koneksi X `[TERAMATI]` | `+10` pts badge `Twitter` | Tidak ditampilkan di UI | Akun off-chain terverifikasi |
| 2026-09-14 → 11-14 | Kampanye: *Vangrid - $100K Airdrop* `[TERAMATI]` | Contribution (detail tidak ditampilkan) | Tidak ditampilkan di UI | Enrolled · `Finalised` |
| 2026-09-18 | Koneksi Email & EVM wallet (`0xe4…03`) `[TERAMATI]` | Tidak ditampilkan delta poin | Tidak ditampilkan di UI | Diset sebagai primary `MINT` wallet |
| 2026-09-29 → 11-29 | Kampanye: *ZeruAI - $50,000 Airdrop + WL* `[TERAMATI]` | Contribution / Reputation | Tidak ditampilkan di UI | Enrolled · `Finalised` |
| 2026-10-01 | Koneksi Solana wallet (`3m…Dh`) `[TERAMATI]` | Tidak ditampilkan delta poin | Tidak ditampilkan di UI | Diset sebagai primary `MINT` wallet |
| 2026-11-12 → 12-12 | Kampanye: *Acurast - $15,000 Stablecoins* `[TERAMATI]` | Mindshare `0.0140%`, mult `—` (2 quote post terlacak 18 Nov) | Final: `665 / 939` (cutoff Top 100) | `Finalised` · `Not Eligible` · Wallet `0xe4…03` |
| 2026-11-19 → 12-24 | Kampanye: *MMIX Districts - GTD Whitelist* `[TERAMATI]` | Reputation & Contribution (`Top 500` masing-masing) | Belum diinspeksi | Enrolled · `Open` |
| 2026-11-24 → 12-22 | Kampanye: *PERPTools - $50,000 in Tokens* `[TERAMATI]` | Contribution | Belum diinspeksi | Enrolled · `Open` |
| 2026-11-25 → 2027-01-20 | Kampanye: *Quip Network - $20,000 USD* `[TERAMATI]` | Contribution | Belum diinspeksi | Enrolled · `Open` |
| 2026-11-26 | Koneksi Solana wallet ke-2 (`9K…ZC`) `[TERAMATI]` | Tidak ditampilkan delta poin | Tidak ditampilkan di UI | `is_mint: false` |
| 2026-12-01 | Koneksi Google account `[TERAMATI]` | Tidak ditampilkan delta poin | Tidak ditampilkan di UI | Account linking |
| 2026-12-01 → 2027-01-26 | Kampanye: *Amadeus - $50,000 in Tokens + WL* `[TERAMATI]` | Rep Mult `×1`; Contrib Mult `×1.25`, mindshare `0.0729%` (1 post terlacak 5 Des) | Rep: `618 / 1,451` (`rank_network: 578`); Contrib: `486 / 1,136` | Enrolled · `Open` (Elig: Top 500 Rep / Top 300 Contrib) |
| 2026-12-03 → 12-31 | Kampanye: *Teneo - $10,000 Stables + $40,000 Airdrop* `[TERAMATI]` | Contribution (`Top 300`) | Belum diinspeksi | Enrolled · `Open` |
| 2026-12-08 → 2027-01-05 | Kampanye: *Handles Link* (`$7K`) & *Fableborne* (`225K $POWER`) `[TERAMATI]` | Contribution (`Top 200` masing-masing) | Belum diinspeksi | Enrolled · `Open` |

*(Catatan: UI Nucleus tidak menyediakan ledger kronologis perubahan skor/rank sebelum→sesudah secara historis `[TERAMATI]`.)*

### 3.3 Komponen Reputasi, Tier, Akses, Referral, Epoch, Kampanye, Decay, dan Verifikasi

1. **Komponen Skor Reputasi (On-Chain vs Sosial)**:
   - **On-Chain**: Agregasi saldo token (Native, Stablecoin, Altcoin, Others; memfilter token spam/likuiditas rendah via `possible_spam`/`low_liquidity`/`verified_contract`), koleksi NFT & valuasi floor, serta kategorisasi transaksi ke 6 vertikal (`NFTs`, `DeFI`, `AI`, `RWA`, `GAMING`, `MEMECOINS`) `[TERAMATI]`.
   - **Off-Chain (Sosial)**: Analisis akun X (followers, rasio aktivitas, status `Account Health` & `Engagement Viability`) plus klasifikasi AI terhadap riwayat tweet ke 15+ narasi kripto dengan `category_confidence` dan `category_weight` `[TERAMATI]`.
   - **Bobot Internal**: Bobot pasti antara On-Chain, Off-Chain, dan Badges dalam membentuk skor `Overall` dihitung di server dan **tidak diekspos** di UI maupun respons GET `[TERAMATI]`.
2. **Skala 7 Tier Berbasis Persentil** (`GET /v1/metrics/reputation-tier`) `[TERAMATI]`:
   - `Tier 7 Unknown` (`min_percentile: 0`, Bottom 10%) → `Tier 6 Fragment` (`10`, Top 90%) → `Tier 5 Trace` (`25`, Top 75%) → `Tier 4 Signal` (`50`, Top 50%) → `Tier 3 Core` (`75`, Top 25%) → `Tier 2 Nexus` (`90`, Top 10%) → `Tier 1 Singularity` (`99`, Top 1%). Dihitung terpisah untuk `overall`, `onchain`, dan `offchain`.
3. **Mekanisme Pembukaan Akses**:
   - **Reputation-gated Access**: Kampanye dual-track (mis. *Amadeus* Top 500 Rep untuk 500 GTD WL; *CyberThrone* Top 1,000 Rep untuk GTD WL) memberi akses langsung berdasarkan peringkat reputasi tanpa wajib membuat konten sosial `[TERAMATI]`.
   - **Holder Multiplier**: Skor Holder Rankings memperbesar atau memperkecil posisi di Reputation Leaderboard harian (`09:00 UTC`) `[TERAMATI]`.
   - **Community & `$AURA`**: Pemilihan *Primary Community* mengagregasi kekuatan komunitas untuk membuka benefit platform; `$AURA` dicatat sebagai mata uang reputasi/kontribusi awal `[TERAMATI]`.
4. **Sistem Invite / Referral**:
   - Satu tautan undangan reusable per akun dengan kuota **`1,000` penggunaan** (tidak terlihat perbedaan kuota antar tier) `[TERAMATI]`.
   - Undangan baru dianggap **Completed** hanya jika invitee menghubungkan seluruh **5 akun** (`Twitter`, `Telegram`, `Discord`, `Email`, dan minimal 1 `Wallet`) `[TERAMATI]`.
   - Skor referral mengikuti `Total Score = Own Score + Network Score` (`GET /v1/referrals/dashboard`); persentase tepat kontribusi setiap Completed User terhadap `Network Score` belum teramati karena pengguna memiliki `0` referral `[TERAMATI]`.
5. **Epoch / Season**:
   - **Nucleus Season 3** (`nucleuscodes-s3`) berlangsung `19 Agu 2026 14:00 UTC` → `19 Okt 2026 14:00 UTC`, mendistribusikan `$AURA` ke Top `5,000` (`2,458` peserta), bertanda `Finalised` meski banner sidebar masih menampilkan `Nucleus S3 Active` bersama `Referral S1 Active` `[TERAMATI]`. Aturan reset/rollover antar-season tidak didokumentasikan di UI `[TERAMATI]`.
6. **Kampanye Native vs Partner**:
   - **Native**: Contribution-only, reward `$AURA`.
   - **Partner**: Contribution-only (mis. *Acurast*, *Fableborne*, *Handles Link*) atau dual-track Reputation + Contribution (*Amadeus*, *CyberThrone*, *MMIX Districts*). Aturan konten: batas **1 tweet/hari** dan **7 tweet/minggu** (tweet terbaik dipilih jika melebihi), deteksi hingga 24 jam + manual `Paste Link`, jendela review `≥72 jam`, penalti multi-project farming/"GM" tanpa konteks/AI slop, bonus screenshot produk asli `[TERAMATI]`. Partner dapat menyuntikkan multiplier khusus (mis. *Amadeus* AMA Hub `1.10×–3×`, *Acurast* durasi perangkat aktif + referral) dan menanggung penuh risiko distribusi token/klaim `[TERAMATI]`.
7. **Decay & Refresh Cadence**:
   - **Holder Rankings Multiplier Decay**: Pada setiap update reputasi harian (`08:00 UTC`), total multiplier bergerak **2 percentage points (pp) mendekati `0%`** sebelum penyesuaian proyek baru ditambahkan. Adjustment dari proyek yang sudah selesai tidak kedaluwarsa `[TERAMATI]`.
   - **Cadence**: Global User & Community Rankings diperbarui tiap **12 jam** (`02:30`/`14:30 UTC`), Holder Rankings & Reputation Leaderboard tiap **24 jam** (`08:00`/`09:00 UTC`) `[TERAMATI]`.
8. **Verifikasi Wallet, Akun X, & On-Chain**:
   - Multi-chain hingga **10 wallet per chain** (`EVM`, `Solana`, `Bitcoin`) dengan flag `is_mint` dan dukungan `delegate_address` `[TERAMATI]`.
   - **Atribusi Permanen**: Wallet yang pernah diverifikasi tetap terikat permanen pada profil untuk perhitungan Holder Rankings meskipun di-unlink; menambahkan wallet baru menghitung ulang riwayat secara retroaktif `[TERAMATI]`.
   - **Kontrak On-Chain**: **Tidak ada** kontrak SBT, EAS attestation, atau reward vault milik Nucleus yang diekspos di UI maupun API yang teramati `[TERAMATI]`.

---

## 4. Rekonstruksi Algoritma (LaTeX) & Validasi terhadap Riwayat Pengguna

### 4.1 Formula Rally

**1. Gate Pass & Gate Multiplier** `[DOKUMENTASI: https://docs.rally.fun/scoring-system]`:
$$\text{gate\_pass} = \mathbb{I}\!\left(\min_{j \in \{1..4\},\, W_{G_j} > 0} G_j > 0\right), \quad g^* = \frac{1}{|G_{\text{active}}|}\sum_{j \in G_{\text{active}}} G_j$$
$$M_{\text{gate}} = \text{gate\_pass} \cdot \Big(1 + \beta (g^* - 1)\Big), \quad \beta = 0.5$$
Untuk semua 4 gate bernilai penuh ($G_1 = G_2 = G_3 = G_4 = 2$), diperoleh $g^* = 2.0 \Rightarrow M_{\text{gate}} = 1.5$.

**2. Campaign Points ($Q$ Score) & Refresh Engagement** `[DOKUMENTASI: https://docs.rally.fun/scoring-system]`:
$$Q_{\text{sub}} = M_{\text{gate}} \cdot \sum_{i=1}^{8} W_i \cdot \tilde{x}_i$$
dengan $\tilde{x} \in \{\widetilde{EP}, \widetilde{TQ}, \widetilde{\log(RT+1)}, \widetilde{\log(LK+1)}, \widetilde{\log(RP+1)}, QR, \widetilde{\log(FR+1)}, \widetilde{\log(IM+1)}\}$ dan $W_i \in [0, 1]$. Pada periode pembaruan berikutnya:
$$Q_{\text{user}}[p] \mathrel{+}= \max\!\big(0,\; Q_{\text{current}} - Q_{\text{baseline}}\big)$$

**3. Transformasi Kurva Distribusi, External Multiplier, & Payout Merkle** `[DOKUMENTASI: https://docs.rally.fun/scoring-system]` `[DOKUMENTASI: https://docs.rally.fun/technical/external-multiplier-api]` `[TERAMATI]`:
$$S_{\text{LB}} = Q_{\text{user}}^{\alpha} \times 100 \quad (\text{skala tampil leaderboard UI; } \alpha \in \{1.0\text{ Balanced},\; 3.0\text{ Default},\; 8.0\text{ Extreme}\})$$
$$S_{\text{final}} = Q_{\text{user}}^{\alpha} \cdot m_{\text{ext}}, \quad \text{share}_u = \frac{S_{\text{final},u}}{\sum_k S_{\text{final},k}}, \quad \text{Payout}_u = \text{share}_u \cdot (1 - f_{\text{fee}}) \cdot P_{\text{gross}} \cdot (1 - r_{\text{ref}})$$
dengan $f_{\text{fee}} = 0.15$ (15% fee protokol) dan $r_{\text{ref}} = 0.10$ bila kreator dirujuk oleh referrer yang aktif pada periode sama (`0` jika tidak).

**4. NFT Staking Daily RLP** `[DOKUMENTASI: https://docs.rally.fun/staking]`:
$$\text{RLP}_{\text{daily}} = \sum_{n \in \text{Staked}_{\text{full-UTC-day}}} \text{BaseRate} \cdot \mu_{\text{tier}(n)}, \quad \text{BaseRate} = 10,\; \mu \in \{1.0, 1.5, 2.0, 3.0\}$$

#### Validasi Numerik Rally terhadap Riwayat Pengguna

| Kasus Uji (Akun Pengguna) | Input Teramati | Hasil Hitung Formula | Nilai Teramati di UI/API | Selisih | Status & Catatan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| *Wizard of Coin* — LB Points | $Q = 4.368$, $\alpha = 3.0$ | $4.368^3 \times 100 = 8{,}333.89$ | `8,334` | `-0.11` (`-0.0013%`) | **Tervalidasi presisi tinggi** (pembulatan bilangan bulat) `[TERAMATI]` |
| *GenLayer 한국어* — LB Points | $Q \approx 4.470$ (`447` pts), $\alpha = 3.0$ | $4.470^3 \times 100 = 8{,}931.46$ | `8,931` | `+0.46` (`+0.0052%`) | **Tervalidasi** ($Q = 4.46992 \Rightarrow 8{,}931.00$ tepat) `[TERAMATI]` |
| *Wizard of Coin* — Payout Merkle | $P_{\text{gross}} = 500$, $f = 0.15$, $\text{share} = 1.7219637\%$ | $425 \times 0.017219637 = 7.318346$ | `7.3183 USDC` | `+0.000046 USDC` | **Cocok eksak** hingga 4 desimal `[TERAMATI]` |
| Referral deduction (live LB `#23`) | Gross est. `14.72`, $r_{\text{ref}} = 0.10$ | Net `13.248`, Referrer `1.472` | `~13.25 − ~1.47` | `< 0.003` | **Cocok eksak** `[TERAMATI]` |

**Analisis Sorsa Boost (`2.50×`) & Sub-komponen $Q$ `[DIDUGA: keyakinan sedang]`:**
Karena $4.368^3 \times 100 = 8{,}334$ cocok langsung tanpa dikalikan `2.50` lagi, terdapat dua kemungkinan yang konsisten dengan data: (a) Sorsa Boost `2.50×` sudah terlipat ke dalam perhitungan `Q` (sebelum cap `5.0`, lalu leaderboard menampilkan $Q^3 \times 100$), atau (b) Sorsa Boost `2.50×` dikalikan di tahap pembagian pool on-chain (sesuai rumus `final_score = raw_score^alpha * multiplier` di docs External Multiplier API) sementara angka `8,334` di kolom `Points` adalah nilai $Q^3 \times 100$ sebelum multiplier (atau sebaliknya, `Sorsa Boost` memperbesar komponen `Engagement Score`). Tanpa akses ke vektor bobot $W_i$ mentah milik kedua kampanye dan nilai `sum(S_all_users)`, kontribusi linear tiap sub-metrik ($EP, TQ, QR, \text{Eng Score}$) ke `4.368` vs `4.470` tidak dapat diidentifikasi secara unik (underdetermined: 2 observasi, 8+ bobot).

---

### 4.2 Formula Nucleus

**1. Effective Reputation & Daily Multiplier Decay** `[TERAMATI]`:
$$R_{\text{eff}} = \max\!\left(0,\; R_{\text{base}} \cdot \left(1 + \frac{M_t}{100}\right)\right)$$
$$M_{t+1} = \operatorname{sign}(M_t)\cdot \max\!\big(0,\; |M_t| - 2\big) + \sum_{k \in \text{CompletedToday}} \Delta_k$$
(dieksekusi harian pukul `08:00 UTC`; adjustment $\Delta_k$ per proyek berada pada rentang $[-100, +100]$ pp dengan plafon lunak $+100$).

**2. Holder Rankings — Kurva Retensi Minter** `[TERAMATI]` `[DIDUGA: keyakinan tinggi]`:
Dengan $r \in [0, 1]$ adalah rata-rata tertimbang waktu (*time-weighted average*) proporsi NFT mint yang dipertahankan selama jendela 7 hari:
$$\Delta_{\text{ret}}(r) = \begin{cases} -100\,(1 - 2r)^2, & 0 \le r < 0.5 \\[4pt] 20\,(r - 0.5), & 0.5 \le r \le 1.0 \end{cases}$$

**3. Holder Rankings — Kurva Akumulasi Ekstra NFT** `[TERAMATI]` `[DIDUGA: keyakinan tinggi]`:
Untuk $x \ge 0$ jumlah ekstra NFT di atas jumlah mint yang ditahan penuh selama 7 hari (asimtot $+90$):
$$\Delta_{\text{acc}}(x) = 90 \cdot \frac{\big(\log_2(1 + x)\big)^{p}}{\big(\log_2(1 + x)\big)^{p} + 3}, \quad p = \frac{\ln 24}{\ln(\log_2 199)} \approx 1.56327$$

**4. Klasifikasi Narasi Tweet (`category_confidence`)** `[TERAMATI]` `[DIDUGA: keyakinan tinggi]`:
$$c_k = \frac{w_k}{\sum_{j=1}^{K} w_j}$$

**5. Konversi Peringkat ke Persentil & Tier** `[TERAMATI]`:
$$\text{Percentile} \approx \left(1 - \frac{\text{Rank}}{N_{\text{total}}}\right) \times 100, \qquad \text{Tier} = \arg\min_{t \in \{1..7\}} \big\{\text{Percentile} \ge \theta_t\big\}$$
dengan ambang $\theta = \{99, 90, 75, 50, 25, 10, 0\}$ untuk Tier 1 (`Singularity`) sampai Tier 7 (`Unknown`).

#### Validasi Numerik Nucleus terhadap Data UI & Akun Pengguna

| Kasus Uji | Input Teramati | Hasil Hitung Formula | Nilai Teramati | Selisih | Status & Catatan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Holder Retention (`0%, 25%, 50%, 75%, 100%`) | $r \in \{0, 0.25, 0.5, 0.75, 1\}$ | `-100.00, -25.00, 0.00, +5.00, +10.00` | `-100.00, -25.00, 0.00, +5.00, +10.00` | **`0.0000`** di seluruh 5 titik | **Cocok eksak** `[TERAMATI]` `[DIDUGA: tinggi]` |
| Holder Accumulation (`x = 1, 2, 5, 10, 50, 198`) | $p = 1.563$ | `22.50, 36.58, 53.58, 62.89, 75.06, 80.00` | `22.50, 36.58, 53.58, 62.89, 75.06, 80.00` | **RMSE `0.00375 pp`** (maks `0.007 pp`) | **Cocok hingga 2 desimal** di seluruh 6 titik `[TERAMATI]` `[DIDUGA: tinggi]` |
| Narrative Normalization (Top 5 akun pengguna) | $w_k \in \{28.4663, 22.2474, \dots\}$, $\sum w \approx 184.30$ | `0.1545, 0.1207, 0.1169, 0.1001, 0.0988` | `0.1545, 0.1207, 0.1169, 0.1001, 0.0988` | `≤ 0.00005` | **Cocok eksak** (184.30 dari 206 tweet terklasifikasi) `[TERAMATI]` |
| Off-Chain Percentile pengguna | Rank `1,152 / 11,689` | $(1 - 1152/11689)\times 100 = 90.14\%$ | `90.20%` (`Tier 2 Nexus`) | `-0.06 pp` | **Cocok sangat dekat** (perbedaan waktu snapshot 12h) `[TERAMATI]` |
| On-Chain Percentile pengguna | Rank `9,261 / 11,460` | $(1 - 9261/11460)\times 100 = 19.19\%$ | `21.14%` (`Tier 6 Fragment`) | `-1.95 pp` | Selisih `1.95 pp`, kemungkinan akibat denominator populasi total (termasuk akun unranked/0-tx) atau jeda sinkronisasi `[DIDUGA: sedang]` |
| Overall Percentile pengguna | On-Chain `21.14%`, Off-Chain `90.20%` | Jika kombinasi linear persentil, butuh $w_{\text{off}} \approx 0.91$ | `83.97%` (`Tier 3 Core`) | Tidak teridentifikasi tunggal | Persentil bukan fungsi linear skor laten; jika distribusi skor skewed/power-law, bobot skor laten 50/50 atau 30/70 tetap dapat menghasilkan persentil gabungan ~84% `[DIDUGA: sedang]` |

---

## 5. Data Model (Entitas, Field, dan Relasi)

Model data berikut direkonstruksi dari observasi payload Network `app.rally.fun` (40+ endpoint) dan `api.nucleus.codes` (33 endpoint) `[TERAMATI]`.

### 5.1 Entitas & Relasi Rally

```mermaid
erDiagram
    USER ||--o{ LOGIN_WALLET : owns
    USER ||--o{ SUBMISSION : submits
    USER ||--o{ ONCHAIN_TX : executes
    USER ||--o{ RLP_LEDGER : earns
    USER ||--o{ STAKING_POSITION : stakes
    USER ||--o{ REFERRAL : refers
    CAMPAIGN ||--|{ MISSION : contains
    CAMPAIGN ||--|{ PERIOD : schedules
    MISSION ||--o{ SUBMISSION : receives
    PERIOD ||--o{ MERKLE_CLAIM : settles
    USER ||--o{ MERKLE_CLAIM : claims
```

| Entitas | Field Kunci (Tipe) | Relasi & Keterangan |
| :--- | :--- | :--- |
| `User` | `id (int)`, `xId (string)`, `xUsername (string)`, `xFollowersCount (int)`, `xVerified (bool)`, `sorsaScore (float)`, `rallyPoints (float)`, `loginWallet (string)`, `hasAlphaAccess (bool)` | Terhubung 1:N ke `LoginWallet`, `Submission`, `RlpLedger`, `StakingPosition`, dan 1:1 ke `OnboardingProfile` & `StreakState` `[TERAMATI]` |
| `Campaign` | `intelligentContractAddress (string)`, `distributionContractAddress (string)`, `chainId (int)`, `tokenAddress (string)`, `tokenSymbol (string)`, `poolGross (decimal)`, `alphaCurve (enum)`, `useMerkleClaiming (bool)`, `externalMultiplierUrl (string?)` | Memiliki 1..N `Mission` dan 1..N `Period`; menyimpan konfigurasi 12 bobot metrik & aturan eligibility `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/scoring-system]` |
| `Mission` | `id (string)`, `campaignAddress (string)`, `type (enum: post\|clipping)`, `evaluateTweetText (bool)`, `rules (string)`, `videoRules (string)`, `sourceVideoUrl (string?)`, `active (bool)` | Bagian dari `Campaign`; menerima `Submission` `[TERAMATI]` |
| `Submission` | `id (string)`, `campaignAddress (string)`, `missionId (string)`, `userXId (string)`, `tweetUrl (string)`, `gates (int[4])`, `quality (EP, TQ)`, `engagement (RT, LK, RP, QR, FR, IM, BM, QT)`, `rawScore (float)`, `leaderboardPoints (int)`, `status (enum)` | Terhubung ke `OnchainTx` (`submit_tweet` → `triggeredTxs: analyze_submission`) dan `SubmissionFlag` `[TERAMATI]` |
| `MerkleClaim` | `campaignAddress (string)`, `periodIndex (int)`, `userXId (string)`, `pointsEarned (float)`, `sharePercentage (float)`, `shareAtto (string)`, `rewardAmount (decimal)`, `proof (string[])`, `claimed (bool)` | Dihasilkan tiap penutupan `Period`; dieksekusi on-chain via `claimMerkleRewards` `[TERAMATI]` |
| `StakingPosition` | `xId (string)`, `wallet (string)`, `tokenId (uint256)`, `rarityTier (enum)`, `multiplier (float)`, `projectedDailyRlp (float)`, `lastRewardDay (date?)` | Diindeks dari kontrak `NFTStaking` Ethereum Mainnet `[TERAMATI]` |

### 5.2 Entitas & Relasi Nucleus

```mermaid
erDiagram
    NUCLEUS_USER ||--o{ LINKED_ACCOUNT : connects
    NUCLEUS_USER ||--o{ WALLET : links
    NUCLEUS_USER ||--|| REPUTATION_SNAPSHOT : has
    NUCLEUS_USER ||--|| TWEET_NARRATIVE_PROFILE : classified_as
    NUCLEUS_USER ||--o{ USER_BADGE : earns
    NUCLEUS_USER ||--o{ ENROLLMENT : joins
    PROJECT ||--o{ ENROLLMENT : has
    PROJECT ||--o{ TRACKED_POST : collects
    HOLDER_PROJECT ||--o{ HOLDER_ADJUSTMENT : scores
    NUCLEUS_USER ||--o{ HOLDER_ADJUSTMENT : impacts
```

| Entitas | Field Kunci (Tipe) | Relasi & Keterangan |
| :--- | :--- | :--- |
| `NucleusUser` | `_id (string)`, `user_id (string)`, `username (string)`, `platform_access (bool)`, `aura_points (number)`, `commitments_completed (int)`, `referred_by (string?)`, `country (string)` | Inti profil; terhubung ke `LinkedAccount`, `Wallet`, `Enrollment`, `UserBadge` `[TERAMATI]` |
| `LinkedAccount` | `account_type (enum: twitter\|google\|discord\|telegram\|email)`, `account_user_id (string)`, `public_metrics (json)`, `verified (bool)`, `linked_at (timestamp)`, `needs_relink (bool)` | 5 koneksi wajib lengkap untuk status referral `Completed` `[TERAMATI]` |
| `Wallet` | `_id (string)`, `chain (enum: EVM\|SOL\|BTC)`, `address (string)`, `is_mint (bool)`, `delegate_address (string?)`, `linked_at (timestamp)`, `last_balance_update (timestamp)` | Maks 10 per chain; atribusi permanen untuk Holder Rankings; menyuplai `WalletBalance` & `CollectiblePortfolio` `[TERAMATI]` |
| `ReputationSnapshot` | `user_id (string)`, `overall (TierObj)`, `onchain (TierObj)`, `offchain (TierObj)`, `holder_balance_pp (decimal)` | Diperbarui berkala (12h global, 24h holder); `TierObj` menyimpan `{tier, name, percentile, next_tier}` `[TERAMATI]` |
| `TweetNarrativeProfile` | `twitter_user_id (string)`, `categories (string[])`, `category_confidence (map<string,float>)`, `category_weight (map<string,float>)` | Diperbarui berkala dari analisis tweet X `[TERAMATI]` |
| `Project` (Opportunity) | `id (string)`, `slug (string)`, `status (enum: open\|closed\|finalised)`, `campaign_type (string)`, `reward_type (string)`, `start_time (timestamp)`, `end_time (timestamp)`, `additional_fields (json)` | Memiliki `Enrollment` (dengan `airdrop_wallets[]`), `ReputationLeaderboardEntry`, `ContributionLeaderboardEntry`, dan `TrackedPost` `[TERAMATI]` |
| `HolderProject` & `Adjustment` | `slug (string)`, `window_days (7)`, `retention_ratio (float)`, `extra_held (float)`, `adjustment_pp (decimal)`, `decayed_balance_pp (decimal)` | Melacak 7 hari pasca-mint dan memperbarui multiplier harian `08:00 UTC` `[TERAMATI]` |

---

## 6. State Machine (Mermaid)

### 6.1 Siklus Hidup Submission (Rally & Nucleus)

```mermaid
stateDiagram-v2
    [*] --> Drafted : "Creator posts on X"
    Drafted --> Submitted : "Submit URL (Rally tx / Nucleus auto-pickup or Paste Link)"
    Submitted --> DuplicateRejected : "Vector similarity duplicate (Rally) or cap exceeded (Nucleus)"
    Submitted --> EligibilityRejected : "External multiplier = 0 / 4xx or unverified"
    Submitted --> UnderEvaluation : "GenLayer analyze_submission / Nucleus 72h review"
    UnderEvaluation --> GateFailed : "Any active gate = 0 (Rally) or AI-slop/spam penalty"
    UnderEvaluation --> Scored : "Validator consensus (var <= 2 pts) / Mindshare credited"
    Scored --> EngagementRefreshed : "Refresh Engagement (+delta Q) in later period"
    EngagementRefreshed --> Scored : "Updated leaderboard points"
    Scored --> FlaggedOrAppealed : "Report an issue / GenLayer Validator Appeal + Bond"
    FlaggedOrAppealed --> UnderEvaluation : "Appeal succeeds -> fresh N+2 committee recomputes"
    FlaggedOrAppealed --> Finalized : "Appeal fails or finality window closes"
    Scored --> Finalized : "Period ends & Merkle root / Final ranking published"
    DuplicateRejected --> [*]
    EligibilityRejected --> [*]
    GateFailed --> [*]
    Finalized --> [*]
```

### 6.2 Siklus Hidup Kampanye (Rally & Nucleus)

```mermaid
stateDiagram-v2
    [*] --> Draft : "Brand configures brief, weights, curve, eligibility"
    Draft --> FundedAndDeployed : "Escrow pool funded (Rally: -15% fee) & IC deployed"
    FundedAndDeployed --> Live : "start_time reached (Open for submissions / enrollment)"
    Live --> PeriodSettling : "Period / epoch end_time reached"
    PeriodSettling --> Live : "Multi-period campaign opens next period"
    PeriodSettling --> Finalised : "Final scores frozen, Merkle root / WL snapshot published"
    Finalised --> Claiming : "Creators claim ERC-20 via claimMerkleRewards or partner portal"
    Claiming --> Archived : "All rewards claimed or claim window closed"
    Archived --> [*]
```

### 6.3 Perpindahan Tier Reputasi (Nucleus 7-Tier Percentile)

```mermaid
stateDiagram-v2
    [*] --> Tier7_Unknown : "Percentile 0 - 9.99%"
    Tier7_Unknown --> Tier6_Fragment : ">= 10%"
    Tier6_Fragment --> Tier5_Trace : ">= 25%"
    Tier5_Trace --> Tier4_Signal : ">= 50%"
    Tier4_Signal --> Tier3_Core : ">= 75%"
    Tier3_Core --> Tier2_Nexus : ">= 90%"
    Tier2_Nexus --> Tier1_Singularity : ">= 99%"

    Tier1_Singularity --> Tier2_Nexus : "Drops < 99% (12h recalc / Holder decay)"
    Tier2_Nexus --> Tier3_Core : "Drops < 90%"
    Tier3_Core --> Tier4_Signal : "Drops < 75%"
    Tier4_Signal --> Tier5_Trace : "Drops < 50%"
    Tier5_Trace --> Tier6_Fragment : "Drops < 25%"
    Tier6_Fragment --> Tier7_Unknown : "Drops < 10%"
```

*(Catatan: Rally juga memiliki sistem **Holder Tier** terpisah untuk RLP — mis. `Bronze` → `Silver` pada rata-rata 30 hari `5,000 RLP` — yang bersifat rolling average sehingga turun otomatis bila saldo RLP dibelanjakan atau tidak dipertahankan `[TERAMATI]`.)*

---

## 7. Analisis Anti-Abuse

| Vektor Serangan | Mitigasi di Rally | Mitigasi di Nucleus | Kelemahan Tersisa `[DIDUGA]` |
| :--- | :--- | :--- | :--- |
| **Copy-paste / Duplicate farming** | Pre-screening *vector similarity* menolak duplikat (`0.0 Duplicate`) sebelum LLM penuh `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/scoring-system]` | Rate limit ketat **1 tweet/hari, 7/minggu** + jendela review `≥72 jam` `[TERAMATI]` | Parafrase ringan masih berpotensi lolos jika ambang cosine terlalu longgar `[DIDUGA: sedang]` |
| **AI Slop & Low-effort reply/GM** | 4 Quality Gates (`0` = diskualifikasi), aturan brief anti-slop & larangan awalan `@`/`#`, serta AI `Quality of Replies` (`QR`) `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/scoring-system]` | Penalti eksplisit untuk multi-project tag, tweet "GM" tanpa konteks, dan AI slop; bonus screenshot asli `[TERAMATI]` | Rally mengecualikan gambar dari evaluasi AI sehingga media asli kurang dihargai `[DOKUMENTASI: https://docs.rally.fun/scoring-system]` |
| **Bot engagement / Fake followers** | Skala logaritmik `log(x+1)` meredam lonjakan artifisial; `Followers of Repliers (FR)` & **Sorsa Score** menilai siapa yang berinteraksi `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/scoring-system]` | Skor `Account Health` & `Engagement Viability` + pemisahan skor On-Chain dan Off-Chain `[TERAMATI]` | Pembelian reply dari akun KOL-farm kecil masih dapat menaikkan `FR` jika tidak ada deteksi graf kolusi `[DIDUGA: sedang]` |
| **Sybil & Multi-account** | Pengikatan X ↔ `XID` on-chain, syarat follower/verified, biaya submit pada kampanye permissionless, larangan self-referral `[TERAMATI]` `[DOKUMENTASI: https://docs.rally.fun/referral-system]` | Syarat **5 koneksi lengkap** untuk referral, atribusi wallet permanen (unlink tidak menghapus penalti), filter transfer/hadiah tak terverifikasi di Holder Rankings `[TERAMATI]` | Tidak ada PoH/biometrik atau zk-identity on-chain di kedua platform `[DIDUGA: tinggi]` |
| **Flipping / Hit-and-run mint** | Tidak dimodelkan langsung (kecuali via External Multiplier API kustom) `[DOKUMENTASI: https://docs.rally.fun/technical/external-multiplier-api]` | Penalti asimetris berat (`-100 pp` jika jual semua vs `+10 pp` jika tahan 100%) + kurva akumulasi diminishing returns `[TERAMATI]` | Decay `-2 pp/hari` membuat penalti `-100 pp` pulih total dalam 50 hari tanpa perbaikan perilaku `[TERAMATI]` `[DIDUGA: tinggi]` |
| **Validator kolusi / LLM bias** | Konsensus multi-LLM GenLayer + commit-reveal + Equivalence Principle (varians ≤ 2 pts) + banding ke komite baru `[DOKUMENTASI: https://docs.genlayer.com/]` | Evaluasi terpusat di backend tertutup (`api.nucleus.codes`); tidak dapat diaudit publik `[TERAMATI]` | UI Rally belum membuka log suara validator secara transparan ke kreator `[TERAMATI]` |

---

## 8. Tabel Perbandingan & Rekomendasi untuk RialFi

| Dimensi | Rally (`app.rally.fun`) | Nucleus (`nucleus.codes`) | Rekomendasi untuk **RialFi** (Adopsi / Ubah / Hindari) |
| :--- | :--- | :--- | :--- |
| **Sumber Nilai Utama** | Payout token langsung (`USDC`, `RLP`, dll.) berbasis poin per kampanye `[TERAMATI]` | Reputasi berjenjang (7 tier) pembuka akses WL/alokasi + mindshare `[TERAMATI]` | **ADOPSI Nucleus + UBAH**: Jadikan **reputasi & akses** (SBT Passport, AccessGate, allowlist, governance, grant ekosistem Rialo) sebagai nilai utama agar patuh kebijakan X Jan 2026. **HINDARI** direct pay-per-post terhubung API X. |
| **Penilaian Konten** | 4 Quality Gates (`0–2`) + Quality (`0–5`) + Engagement log-scaled + AI `QR` `[DOKUMENTASI: https://docs.rally.fun/scoring-system]` | Klasifikasi 15 narasi + mindshare % + cap 1/hari 7/minggu `[TERAMATI]` | **ADOPSI Rally + UBAH**: Pakai 4 Quality Gates + Quality + log-scaled engagement + cap frekuensi ala Nucleus (maks 2/hari, 7/minggu) dan **ikut evaluasi media/screenshot** (perbaiki celah Rally). |
| **Konsensus AI** | Multi-LLM GenLayer (Optimistic Democracy, varians ≤ 2 pts) `[DOKUMENTASI: https://docs.rally.fun/scoring-system]` | Scoring terpusat tertutup `[TERAMATI]` | **ADOPSI prinsip Rally + UBAH ke Rialo**: Panel **3 model LLM heterogen** dijalankan via Rialo TEE / native verifiable HTTPS call dengan aturan konsensus median + batas varians, dan rekam hash bukti evaluasi on-chain. |
| **Skor Reputasi & Decay** | Rolling 30-day RLP Holder Tier (hanya berbasis saldo RLP) `[TERAMATI]` | On-Chain + Off-Chain terpisah, 7 tier persentil, Holder Rankings + decay `-2 pp/hari` `[TERAMATI]` | **ADOPSI Nucleus + UBAH**: Gabungkan skor **Social Quality (mindshare AI)** + **On-Chain Rialo Activity** + **Consistency/Retention**, gunakan decay eksponensial ringan (mis. 5%/epoch inaktif) agar skor tidak basi, dan **HINDARI** opaque black-box weights (publikasikan bobot on-chain). |
| **Settlement & Identitas On-Chain** | Multi-chain kompleks (GenLayer → zkSync → Base via LayerZero) + Merkle claim `[DOKUMENTASI: https://docs.rally.fun/technical]` | Tidak ada kontrak reputasi/SBT on-chain teramati `[TERAMATI]` | **ADOPSI Merkle Root Rally + UBAH ke Rialo-native**: Simpan seluruh state (IdentityRegistry, EpochScoreRoot, SBT ReputationPassport, AccessGate, CampaignVault, DisputeModule) langsung di **Rialo** tanpa bridge 3-hop. |
| **Ingesti Data Sosial** | Terikat erat ke X OAuth + X syndication API `[TERAMATI]` | Terikat erat ke X scraping/API + manual `Paste Link` `[TERAMATI]` | **ADOPSI manual `Paste Link` Nucleus + PERLUAS**: Hilangkan ketergantungan API X untuk reward; dukung **manual URL submission + verifiable snapshot** untuk X, serta adapter penuh **Threads, Bluesky (ATProto), dan Farcaster**. |
| **Kurva Distribusi** | Pangkat $\alpha \in \{1, 3, 8\}$ (`Extreme` memberi 99% ke Top 10%) `[DOKUMENTASI: https://docs.rally.fun/scoring-system]` | Cutoff Top N (mis. Top 100/300/500) + multiplier `[TERAMATI]` | **UBAH**: Gunakan eksponen moderat ($\alpha \in [1.0, 2.0]$) untuk mindshare & akses berjenjang; **HINDARI** $\alpha = 8$ yang memicu dominasi paus dan mematikan kreator menengah. |
| **Banding & Transparansi** | Protokol punya Validator Appeal + bond, tapi UI hanya `Report an issue` `[TERAMATI]` `[DOKUMENTASI: https://docs.genlayer.com/]` | Tidak ada mekanisme banding transparan `[TERAMATI]` | **ADOPSI & PERBAIKI**: Bangun `DisputeModule` on-chain penuh dengan jendela challenge 48 jam, bond, dan panel eskalasi transparan yang menampilkan skor & alasan tiap model ke kreator. |

---

## 9. Pertanyaan Terbuka (Belum Bisa Dipastikan)

1. **Rally — Penempatan eksak Sorsa Boost (`2.50×`) dan vektor bobot $W_i$ mentah**: Respons API kampanye yang tertangkap tidak memuat angka bobot $W_1..W_{12}$ per kampanye maupun `sum(S_all_users)`, sehingga belum dapat dipastikan apakah `Sorsa Boost 2.50×` diterapkan di dalam $Q$ atau sesudah $Q^\alpha$ pada kontrak distribusi.
2. **Rally — Mekanisme internal tombol `Report an issue` dan daftar model LLM validator GenLayer**: Karena batasan read-only, form `Report an issue` tidak disubmit dan UI tidak menayangkan suara individual validator ataupun nama model LLM per ronde.
3. **Rally — Sub-halaman `/rewards/spins` dan `/rewards/advent`**: Mengalami timeout navigasi saat inspeksi, sehingga peluang drop probabilistik Spins Beta tidak teramati.
4. **Rally — ABI penuh kontrak Base/zkSync (`CampaignFactory`, `XID`, `BridgeReceiver`, Merkle Distributor)**: Kontrak-kontrak tersebut belum terverifikasi source/ABI-nya pada Sourcify maupun Routescan (hanya `NFTStaking` dan `Wingston` di Ethereum Mainnet serta proxy `Treasury` di Base yang terverifikasi secara publik).
5. **Nucleus — Formula bobot internal `Overall` (On-Chain vs Off-Chain) dan `Own Score` (`56.00`)**: Dihitung penuh di server tanpa dokumentasi publik; satu titik akun tidak cukup untuk mengidentifikasi bobot skor laten secara unik.
6. **Nucleus — Formula `Network Score` referral & aturan rollover antar-season**: Karena akun pengguna memiliki `0` referral dan `0 $AURA`, persentase kontribusi referral ke `Network Score` serta mekanisme transisi *Nucleus Season 3 → Season 4* belum teramati.
7. **Nucleus — Mekanisme distribusi token/WL on-chain**: Tidak ada kontrak pintar milik Nucleus yang muncul di UI/API; alur klaim akhir diserahkan ke portal masing-masing partner.
