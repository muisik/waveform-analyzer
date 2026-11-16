# Waveform & Fault Candidate Analyzer — Teknik Teslim ve Mimari Raporu

**Tarih:** 16 Kasım 2026  
**Sürüm:** v1.0 (v0.6 keşif prototipinden modüler üretime ve tek dosya `.exe` paketine geçiş)

---

## 1. Yönetici Özeti ve Çözülen Problem

Teknik servis ve test laboratuvarlarında doğrusal potansiyometrik sensörlerin UNI-T UTD2152S-E osiloskobuyla kaydedilen `.rec` ve `.csv` çıkışlarını çevrimdışı incelemek, sinyali ham kod düzeyine kadar büyütmek ve doğal hareket / yön değişimi / kuantalama adımlarını gerçek elektriksel kararsızlık ve kontak kesintisi adaylarından ayırmak amacıyla **Waveform & Fault Candidate Analyzer** geliştirilmiştir.

Uygulama hem **modüler kaynak kod (`src/*`)**, hem **tek dosya çevrimdışı HTML (`dist/Waveform_Analyzer.html`)**, hem de herhangi bir kurulum gerektirmeyen **tek dosya Windows çalıştırılabilir uygulaması (`Waveform_Analyzer.exe`)** olarak paketlenmiştir.

---

## 2. Mimari Yapı ve Katman Ayrımı

Temel mimari ve sinyal doğruluk ilkelerine uygun olarak 3 katmanlı mimari uygulanmıştır:

1. **Katman 1 — Ham Kayıt ve Provenance (`src/io/rec-parser.js`, `src/io/csv-parser.js`):**
   - Orijinal `.rec` ikili (binary) dosyasının 32 baytlık başlığı, `validFrameCount` (geçerli kare sayısı), her kare/kanalın 504 baytlık blok başlığı, `BigInt` (`uint64`) zaman sayaçları ve 1.600 adet `Uint8Array` ham ADC kodu hiçbir değişikliğe uğramadan saklanır.
   - `SAMPLE_NOISY.rec` içindeki 37–75. slotlarda yer alan 39 adet eski (stale) kayıt bloğu aktif veriye dahil edilmez; ancak tanısal metadata (`staleSlotInfo`) içinde raporlanır.
   - Gömülü örnek kayıtlar (`SAMPLE_CLEAN.rec`, `SAMPLE_NOISY.rec`, `SAMPLE_FRAME1.csv`) v0.6'daki ön-işlenmiş JSON yerine **orijinal ikili dosyaların kayıpsız GZip sıkıştırması** olarak gömülmüştür; açıldığında gerçek `parseREC` ve `parseCSV` katmanından geçer.

2. **Katman 2 — Fiziksel Birime Dönüşüm ve Çapraz Doğrulama (`src/calibration/voltage.js`):**
   - Varsayılan REC dönüşüm formülü:
     - `step_V = V_per_div / 25` (`step_mV = V_per_div * 40`)
     - `zero_code = 128 - offset_code`
     - `voltage_V = (raw_code - zero_code) * step_V`
   - Her kare ve kanal için dönüşüm izlenebilirlik statüsü tutulur:
     - `csv_cross_checked`: Eşlik eden CSV ile tüm 3.200 noktada `≤ 1e-9 V` farkla doğrulanan kare (`SAMPLE_NOISY.rec` Kare 1 ↔ `SAMPLE_FRAME1.csv`).
     - `file_metadata_inferred`: Dosya başlığındaki ölçek/ofset değerinden türetilen varsayılan dönüşüm.
     - `manual_unverified`: Kullanıcının gelişmiş panelden belirli bir `(kanal, V/div, ofset)` grubuna uyguladığı manuel kalibrasyon.
     - `csv_voltage`: CSV dosyasından doğrudan okunan fiziksel gerilim (ham kod uydurulmaz ve yeniden kalibre edilmez).

3. **Katman 3 — Görünüm, Ölçüm İmleçleri ve Yardımcı Aday Analizi (`src/time/nominal-axis.js`, `src/analysis/local-variation.js`, `src/analysis/events.js`, `src/model/recording.js`, `src/ui/viewer.js`):**
   - Osiloskop tipi `V/div` (`2 V/div` – `5 mV/div`), merkez gerilimi ve bölme sayısı (`8 div` / `10 div`) **yalnızca Y ekseni görünümünü** değiştirir; hiçbir ölçümü, istatistiği veya dışa aktarılan veriyi etkilemez.
   - Komşu kareler arasına `null` ayırıcı konularak doğrulanmamış kare geçişlerinde yapay çizgi çekilmesi engellenir.

---

## 3. v0.6 Prototipinden Taşınan, İyileştirilen ve Değiştirilen Özellikler

| Özellik / Alan | v0.6 Prototip Durumu | v1.0 Yeni Uygulama Durumu |
|---|---|---|
| **Varsayılan Ana Ekran ve Progressive Disclosure** | Tüm tablolar, kartlar ve analiz ayarları tek sayfada sürekli açıktı. | **Sade Osiloskop Ana Ekranı:** Varsayılan ekranda yalnızca kompakt üst kontrol çubuğu (*Dosya Aç, Örnek Seçimi, Tüm Kayıt, Oto Y / CH1 Y / CH2 Y, V/div + Merkez, A/B İmleç, Aday Gezinme, Tam Ekran, Gelişmiş Ayarlar*) ile ekranın büyük bölümünü kaplayan iki senkronize grafik bulunur. Beş analiz modu, blok genişliği, hassasiyet/eşik ayarları, Top 10 tablosu, şüpheli olay listesi, mikro-örnek denetçisi, REC metadata, manuel kalibrasyon, CSV çapraz doğrulaması, ürün bilgileri ve gelişmiş CSV dışa aktarma **varsayılan olarak gizli `⚙️ Gelişmiş Ayarlar` çekmecesi** altında toplanmıştır. |
| **Alt panel tıklaması (FR-05)** | Alt yerel değişim grafiğine tıklanınca yalnızca 1.600 noktalık tam kareye (`0,5 s`) gidiyordu. | Tıklanan bloğa (`±1,5` blok bağlam penceresiyle) doğrudan yakınlaşır, bloğu mavi vurgu bandıyla işaretler ve Y eksenini sığdırır. |
| **İki Nokta Ölçüm İmleci (FR-10)** | Yalnızca temel hover vardı; A/B imleci yoktu. | **A ve B İki Nokta Ölçüm İmleci** eklendi (`Shift+Tık = A`, `Alt+Tık = B` veya butonla seçim). `ΔV` (V/mV), `LSB` adım farkı, `Δt` (nominal ms) ve girilmişse `%FS` / eşdeğer `mm` dalgalanmasını canlı hesaplar. |
| **Şüpheli Bölge / İnceleme Adayı Gösterimi** | Yalnızca ölçek/zaman bayrakları (`flags`) vardı; sinyal içi aday taraması yoktu. | Altı durum (*ani gerilim sıçraması, kontak kesintisi/seviye kopması, yerel kalınlık artışı, sürekli yüksek dalgalanma, referans/besleme kararsızlığı, ölçüm sınırına ulaşma*) arka planda birlikte taranır. Grafikte küçük, dikkat dağıtmayan işaretçiler gösterilir; tıklandığında ilgili bölgeye yakınlaşır ve 6 alanlı kısa özet kartı açar (*Kanal, Konum, Ölçülen Sapma, LSB Karşılığı, Şüphe Nedeni, Diğer Kanalın Eşzamanlı Davranışı*). İnceleme adayları kesin arıza hükmü olarak sunulmaz. |
| **Eşdeğer Konum Dalgalanması (İsteğe Bağlı)** | Yoktu. | Gelişmiş çekmecedeki isteğe bağlı ürün bilgileri paneline *Etkin ölçüm stroku (mm)*, *Nominal çıkış gerilim aralığı (V)* ve *Teknik dalgalanma toleransı (mV)* girildiğinde gerilim dalgalanması `mV`, `%FS` ve eşdeğer `mm` konum dalgalanması olarak gösterilir (ölçülmüş mekanik konum veya lineerite hatası olarak adlandırılmaz). |
| **Gelişmiş İnceleme Modları & Çift Y Ekseni** | Tek alt panel modu (`64` nokta `P5–P95`) ve tek ortak Y ekseni vardı. | `⚙️ Gelişmiş Ayarlar` çekmecesi altında **5 Alt Panel Analiz Modu**, **5 Blok Genişliği (`16–256` nokta)**, **Bağımsız Çift Dikey Eksen (`CH1 Sol V · CH2 Sağ V`)**, **Fare Modu Seçici** ve **Mikro-Örnek & ADC Çift Denetçisi** sunulur. |
| **Kanal Rolü Önerisi (FR-06, Böl. 7)** | Yoktu. | Veri yayılımı ve eğim davranışından otomatik rol önerisi (`Besleme / Referans Adayı`, `Cetvel Çıkışı Adayı`, kısa/sabit veride güvenli `Bilinmiyor`) ve kullanıcı rol seçimi eklendi. |
| **Gömülü Demo Verileri (FR-16)** | 1,28 MB ön-işlenmiş JSON (`SAMPLES`), `SAMPLE_FRAME1.csv` eksikti, çalışma dosyası ayrımı yoktu. | Gerçek ikili `SAMPLE_CLEAN.rec`, `SAMPLE_NOISY.rec` ve `SAMPLE_FRAME1.csv` dosyaları kayıpsız GZip olarak gömüldü; başlıkta açık **`Örnek Fixture`** vs **`Çalışma Dosyası`** rozeti gösterilir. |
| **Performans & 3,2M Nokta Kapasitesi** | Her nokta için 5 elemanlı JS dizisi (`customdata`) üretiliyordu; büyük kayıtlarda yüksek bellek tüketimi. | `Uint8Array` / `Float64Array` ve `O(1)` indeks tabanlı nokta okuma (`inspectPoint`). 150.000 nokta üstü görünümde kare sınırlarını ve min/max zirvelerini koruyan **render-only zarf azaltma**, yakınlaşınca **%100 ham noktalar**. |
| **Masaüstü Dağıtım (`.exe`)** | Sadece HTML dosyasıydı. | `Waveform_Analyzer.exe` (1,56 MB) tek dosya çalıştırılabilir Windows uygulaması olarak paketlendi; komut satırından veya sürükle-bırak ile `.rec`/`.csv` açmayı destekler. |

---

## 4. REC Formatı Araştırma Notları ve Bilinen Sınırlamalar (Known Limitations)

1. **Gözlemlenen Blok Başlığı Alanları (504 Bayt):**
   - `block + 0` (`uint32`): `1` (blok işaretçisi).
   - `block + 8` (`uint64 LE`): Zaman sayacı (`SAMPLE_CLEAN` ve `SAMPLE_NOISY`'de ardışık kareler arası medyan fark `~396,6 ms`; aynı karede `CH2 − CH1` farkı `~ −67,6 µs`).
   - `block + 20` (`uint16`): `32000` (olası iç donanım tampon boyutu adayı; doğrulanmadı).
   - `block + 32` (`uint64 LE`): `50000000000` (`50 × 1e9`; `50 ms/div` zaman tabanı ile ilişkili aday alan).
   - `block + 108` (`uint32`): `1600` (kayıtlı nokta sayısı).
   - `block + 112` (`uint64 LE`): `500000000` (`/ 1e9 = 0,5 s` nominal pencere süresi).
   - `block + 384` (`uint16`): Dikey ölçek seçici indeks adayı (`2 V/div` iken `10`, `1 V/div` iken `9`).
   - `block + 386` (`uint16`): `mV/div` cinsinden dikey ölçek (`2000` → `2 V/div`, `1000` → `1 V/div`).
   - `block + 398` (`int16`): Ham dönüşüm ofset kodu (`96` veya `50`).
2. **Zaman Ekseni ve Çift Örnek Davranışı Sınırlamaları:**
   - `40 kSa/s` örnekleme hızında 1.600 nokta `40 ms` ederken, ekran penceresi `50 ms/div × 10 = 0,5 s`'dir. Ayrıca `SAMPLE_NOISY` ilk karesinde `CH2` çiftlerinin `799/800`'ünde, `CH1` çiftlerinin `740/800`'ünde `v[2k] ≥ v[2k+1]` sıralaması gözlenmiştir. Bu durum cihazın ekran belleğine min/max çiftleri veya azaltılmış örnekler yazıyor olabileceğini gösterir.
   - Bilinen frekanslı harici sinyal üreteciyle saha doğrulaması yapılana kadar X ekseni **nominal kayıt süresi** olarak tutulur ve µs düzeyinde olay süresi veya FFT/frekans spektrumu iddiasında bulunulmaz.

---

## 5. Çalıştırma, Derleme ve Test Talimatları

### Tek Dosya `.exe` veya `.html` Çalıştırma
- **Windows Uygulaması (`.exe`):** Proje kök dizinindeki `Waveform_Analyzer.exe` (veya `dist/Waveform_Analyzer.exe`) dosyasına çift tıklayın. Ayrıca bir `.rec` veya `.csv` dosyasını doğrudan `Waveform_Analyzer.exe` üzerine sürükleyip bırakarak açabilirsiniz.
- **Çevrimdışı Web Dosyası (`.html`):** `dist/Waveform_Analyzer.html` dosyasını herhangi bir modern tarayıcıda doğrudan açabilirsiniz.

### Otomatik Testleri ve Paketi Yeniden Çalıştırma
```powershell
# 1. Bağımsız Python fixture doğrulaması
python verify_fixtures.py

# 2. Birim, regresyon, negatif parser, kalibrasyon invariant ve 3.2M nokta performans testleri
node tests/run-tests.js

# 3. Tek dosya HTML ve tek dosya EXE paketini yeniden oluşturma
node scripts/build-bundle.js

# 4. Headless tarayıcı (Edge) ve EXE smoke testleri
python tests/smoke-test.py
```
