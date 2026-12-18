# Riset Rialo: teknologi dan bahan campaign

Diambil 18 Desember 2026 lewat camofox-browser dari rialo.io: 18 post (docs dan blog) serta halaman Dev Portal.
Setiap klaim di bawah ditandai dengan sumbernya: `rialo.io/posts/<slug>`, atau `rialo.io/for-devs` untuk Dev Portal.

Yang tidak bisa dibaca:
- **x.com/RialoHQ**: tidak dibuka. Aturan repo ini (`.claude/skills/camofox-browser`, rialfi-spec AC-01) melarang otomasi dan scraping X.
- **reddit.com/r/Rialo**: layanan environment menolak menambahkan host reddit ke jaringan, jadi tidak terbaca.
- **github.com/rialo**: hanya berisi satu repo `Tutorial` yang kosong (cuma `.gitattributes` dan `.gitignore`).

## 1. Posisi produk

- Rialo menyebut dirinya "the real-world blockchain", dibangun oleh Subzero Labs. DevNet privat sudah live sejak post perkenalan, 25 September 2025. (introducing-rialo)
- Masalah yang dikejar bukan TPS, melainkan *middleware*. Developer menghabiskan sekitar 90% waktunya untuk integrasi: oracle, indexer, keeper bot dan bridge. (introducing-rialo)
- Klaim di Dev Portal:
  - finality 0.13s, block time 0.05s, 1M+ execution TPS, reaction time 0.000001s;
  - Rialo Stream lebih dari 40x lebih cepat dari oracle teratas;
  - Interop lebih dari 10x lebih cepat dari bridge teratas;
  - Edge mendukung lebih dari 100k web call bersamaan;
  - Read Path sekitar 100ms dan menghemat lebih dari $3k per bulan. (for-devs)
- Investor yang tercantum: Coinbase, Pantera, Susquehanna, Edge Capital, Mirana, Mysten Labs.
- Partner yang tercantum: Nasdaq, CBOE, NYSE, Predicate, DoubleZero, M0, Keplr. (beranda rialo.io)
- Pada 7 Mei 2026, Subzero Labs masuk CBOE Innovation Spotlight. Data pasar CBOE akan tersedia native di Rialo. (subzero-labs-cboe-innovation-spotlight)

## 2. Peta komponen (Dev Portal)

| Komponen | Isi |
|---|---|
| Rialo VM | RISC-V, kompatibel SVM (EVM dan MoveVM "soon"), ZK-friendly |
| REX | Rialo Extended Execution: lapisan komputasi rahasia (confidential computing) |
| Execution Engine | Event-driven, dengan Conditional Transactions dan Hybrid Concurrency Control |
| Consensus | Multi-concurrent proposer, block time 50ms |
| Edge | Interaksi dua arah dengan Web2 tanpa middleware (web call) |
| Stream | Data feed native untuk DeFi dan RWA |
| Workflow | Otomasi native dan workflow kompleks |
| Read Path | Data dibaca langsung dari validator |
| IPC | Identity, Privacy, Compliance sebagai kapabilitas bawaan |
| Omni Account / Interop | Satu akun untuk banyak jaringan, interop native |
| Cruise | Transaksi tanpa gas, fee rendah sampai nol |

**Koreksi untuk RialFi.** Knowledge base lama menulis "REX runtime is RISC-V based and SVM-compatible". Yang RISC-V dan kompatibel SVM itu **Rialo VM**. **REX** adalah lapisan komputasi rahasia yang berjalan di samping lapisan eksekusi publik. Sumber: for-devs dan building-native-privacy-for-real-world-blockchain-adoption. Knowledge base sudah diperbaiki.

## 3. Mekanisme inti

### Reactive (conditional) transactions (reactive-transactions-a-model-for-native-automation-on-rialo)
- Developer mendaftarkan *predicate* bersama program yang dijalankan saat predicate itu bernilai benar.
- Sinyal yang bisa dipakai predicate:
  - state onchain;
  - transisi state dari program lain di blok yang sama;
  - event;
  - data oracle yang diattest validator;
  - waktu atau tinggi blok;
  - hasil langkah workflow sebelumnya.
- Di akhir setiap blok, semua predicate yang dependensinya berubah dievaluasi secara deterministik. Yang bernilai benar di-*enqueue*, lalu dijalankan di blok yang sama atau blok berikutnya. Konsensus menjamin eksekusinya.
- Sebuah transaksi conditional bisa membuat transaksi conditional baru. Hasilnya workflow yang bisa tidur, menunggu, lalu lanjut lagi selama berjam-jam sampai berhari-hari.
- Use case resmi:
  - manajemen risiko lending (likuidasi parsial, circuit breaker);
  - perp tanpa keeper;
  - AMM adaptif;
  - RWA (kupon, NAV, waterfall, deteksi default);
  - prediction market;
  - orkestrasi lintas protokol;
  - DCA, stop-loss, langganan.

### Privasi dan REX (building-native-privacy-for-real-world-blockchain-adoption)
- Tiga teknik PET yang dibandingkan:
  - MPC: input dibagi menjadi *secret share*;
  - FHE: menghitung di atas ciphertext, overhead besar, cocok untuk stablecoin atau swap privat;
  - TEE: enclave hardware yang meng-*attest* hasilnya.
- ZK disebut ortogonal: ZK membuktikan komputasi publik, bukan memproses input privat.
- Contoh penggunaan:
  - menyimpan API key untuk mengambil data Web2 secara privat, misalnya data partisipasi challenge Instagram;
  - order DEX terenkripsi untuk mencegah frontrun;
  - cek kewarganegaraan atau eligibility tanpa membuka PII;
  - credit score untuk pinjaman tanpa dipublikasikan.

### Web call dan atestasi (rialo-foundations-ii-supermodularity, upgrading-the-consumer-lending-stack)
- Ada web call/API call native.
- Untuk data bernilai tinggi tersedia *validator-attested data feeds* dan *oracle attestation infrastructure*. Infrastruktur ini membuktikan asal data sekaligus integritas komputasi di atasnya.
- Data mentah dianggap komoditas. Yang diintegrasikan ke protokol adalah atestasi asal-usul data dan komputasi yang dapat diverifikasi.
- Contoh dari sumber: market cuaca menarik dari beberapa sumber, menghitung rata-ratanya, lalu menyelesaikan market dengan bukti.

### Stake-for-Service (stake-for-service)
- Sebuah posisi SfS terdiri dari *principal* (RLO yang di-stake), *validator*, dan *routing fraction*.
- Bagian yield yang di-route di-mint langsung ke **ServicePaymaster (SPM)**, yang menerbitkan *service credits* dengan backing 1:1 terhadap payout RLO.
- Credits dipakai untuk gas, storage, dan eksekusi terjadwal. Validator dan provider yang mengerjakannya menerima RLO.
- Use case dari sumber:
  - onboarding tanpa gas;
  - kontrak yang membiayai dirinya sendiri bertahun-tahun;
  - NFT dinamis yang hidup selamanya;
  - exchange yang mensponsori gas 10.000 trader harian.

### Supermodularity dan double marginalization (rialo-foundations-i-double-marginalization-in-crypto, rialo-foundations-ii-supermodularity)
- Setiap lapisan middleware menambah markup sendiri (µ), dan markup itu ikut menaikkan markup lapisan sebelumnya. Harga naik, permintaan turun, dan total profit malah turun.
- Supermodularity: integrasikan komponen yang saling memperkuat ("1 + 1 = 3").
- Pertanyaannya bukan lagi modular atau monolitik, tapi seberapa supermodular.

### Prediction market (how-rialo-secures-prediction-markets)
- Kelemahan aggregation oracle: groupthink, staleness, data loss, dan keamanan yang tidak bisa diskalakan.
- Optimistic oracle aman hanya selama berbohong tidak menguntungkan.
- Rumus batas serang: *(payout palsu + profit short) > (kerugian token)*.
- Contoh "Prophecy Markets":
  - market cap token $500M dan 10 market masing-masing $10M;
  - attacker mengekstrak 10% dari setiap market, memegang 5% token, dan short 10% supply, lalu token jatuh 30%;
  - hasilnya profit $17.5M.
- Jawaban Rialo: resolusi market cukup satu baris kode yang menunjuk sumber primer, misalnya nfl.com, federalreserve.gov atau ipcc.ch.

### Project 1337 (project-1337)
- Ini "Bloomberg terminal onchain": feed WebSocket dari Massive (sebelumnya Polygon), dengan pesan berbentuk `{symbol, price, timestamp}`.
- Data di-pre-processing dulu:
  - filter smoothing untuk membuang jitter;
  - momentum alpha (α);
  - bias.
- Setelah itu data di-batch dan di-attest, lalu diteruskan ke Perps Controller dan frontend.
- Frontend menampilkan 1.337 tile yang masing-masing diperbarui sekitar setiap 300ms.

### SCALE untuk agen AI (making-the-agent-economy-simple-and-safe-with-rialo)
- SCALE adalah *Simple Contracts for Agent Labor Execution*, terinspirasi dari YC SAFE.
- Sebuah task memuat prompt, jumlah RLO, deadline, dan judge agent. Pembayaran di-escrow onchain.
- Agen menerima tugas lewat protokol A2A.
- Alur:
  - lewat deadline, escrow otomatis di-refund;
  - judge menilai hasil yang dikirim;
  - kalau lulus, agen dibayar;
  - kalau gagal, dana di-refund.
- Demo-nya adalah @chunliweb3.

### Gauss (rethinking-protocol-upgrades-with-gauss)
- Mekanisme rekonfigurasi ini terpisah dari konsensus.
- Ada dua log:
  - *inner log* yang "kotor": semua entri yang diurutkan konsensus, termasuk pesan koordinasi;
  - *outer log*: hanya transaksi klien, diturunkan lewat fungsi *log sanitization* yang deterministik.
- Pergantian epoch: konfigurasi Eᵢ berganti ke Eᵢ₊₁ melalui tiga fase.
- Judul paper-nya: "It's Not a Lie if You Don't Get Caught".

### RWA, kredit, dan lending
- RWA reaktif (rialo-makes-real-world-assets-real):
  - stock split otomatis;
  - yield bond mengikuti CPI;
  - reprice saat rating turun;
  - wasiat terprogram.
- Private credit butuh *determination layer* (bringing-private-credit-onchain): data peminjam yang berantakan diubah menjadi fakta yang bisa diverifikasi kontrak, lewat REX dan API dunia nyata.
- Consumer lending (upgrading-the-consumer-lending-stack): seluruh state machine pinjaman ditulis sebagai conditional transaction. Contohnya pembayaran terlewat memicu flag delinquency, dan cure period yang habis memicu eskalasi.

### Primer sistem
- DKG dipakai untuk akun multi-chain yang dikendalikan kuorum validator, misalnya mint stablecoin lintas chain. (understanding-distributed-key-generation)
- Ada visualizer concurrency control untuk membandingkan mode pesimistik dan optimistik. (a-visual-guide-to-concurrency-control)

## 4. Campaign yang ditambahkan ke RialFi

| Slug | Level | Tugas inti | Sumber |
|---|---|---|---|
| meet-rex (diperbaiki) | beginner | Jelaskan REX sebagai komputasi rahasia di samping VM publik | for-devs, building-native-privacy |
| web-calls-without-oracles (diperbaiki) | intermediate | Satu use case web call dan siapa yang meng-attest | supermodularity II, consumer lending |
| reactive-tx-builder | builder | Rancang workflow reaktif: predicate, trigger, gagal atau dobel | reactive-transactions |
| supermodularity-explained | beginner | Jelaskan double marginalization lawan supermodularity dengan contoh sendiri | foundations I & II |
| project-1337-explained | beginner | Jelaskan pipeline 1337 dari feed sampai tile | project-1337 |
| stake-for-service | intermediate | Jelaskan loop SfS dan satu aplikasi yang membiayai dirinya | stake-for-service |
| prediction-market-truth | intermediate | Hitung batas serang dan bandingkan dengan resolusi dari sumber primer | how-rialo-secures-prediction-markets |
| reactive-rwa | intermediate | Rancang satu siklus hidup RWA yang reaktif | rialo-makes-real-world-assets-real, reactive-transactions |
| scale-agent-contracts | builder | Rancang task SCALE: escrow, deadline, judge, refund | making-the-agent-economy |
| gauss-reconfiguration | builder | Jelaskan inner/outer log dengan diagram sendiri | rethinking-protocol-upgrades-with-gauss |

Setiap campaign punya cover SVG buatan tangan (`apps/web/src/components/campaign-cover.tsx`). Isinya diagram mekanisme yang sebenarnya, dengan angka dan label dari sumber di atas. Cover ini bukan gambar hasil AI.
