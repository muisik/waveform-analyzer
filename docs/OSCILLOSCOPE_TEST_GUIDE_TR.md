# UNI-T UTD2152S-E Osiloskop Ölçüm ve Kayıt Başlangıç Kılavuzu (TR)

> **DURUM / UYARI:** Bu doküman doğrulanmış bir üretim kalite standardı veya kabul kriteri değildir; saha ve üretici dokümantasyonu teyit edilene kadar kullanılan **başlangıç test profilidir**. Nihai ölçüm protokolü üretici kılavuzu ve saha doğrulaması sonrasında kesinleştirilecektir.

---

## 1. Bağlantı, Topraklama Güvenliği ve Kanal Düzeni

- **Ortak Topraklama Uyarısı:** UNI-T UTD2152S-E osiloskobunda CH1 ve CH2 prob toprak klipsleri cihaz şasesi üzerinden **ortak toprak** ile birbirine bağlıdır (izole kanal değildir). İki kanalı test düzeneğine bağlarken tüm toprak klipslerini aynı güvenli referans noktasına bağlayın; kısa devre ve toprak döngüsü (ground loop) riskini önleyin.
- **Kanal Rolü Doğrulaması:**
  - **Cetvel Çıkışı Kanalı:** Doğrusal cetvelin mekanik hareketine bağlı değişen wiper (sürgü) gerilim çıkışını ölçer.
  - **Noise Kanalı:** Genellikle sabit/dar bantta seyreden ve servis ekibinin hoparlör üzerinden de dinlediği gürültü hattını ölçer.
  - **Devre ve Hoparlör Dokümantasyonu:** Noise ölçüm devresinin bağlantı şemasını, kuplaj elemanlarını (varsa kondansatör/direnç/amplifikatör) ve hoparlör paralellemesinin ölçüm noktasına yük bindirip bindirmediğini test notuna mutlaka kaydedin.

---

## 2. Başlangıç Osiloskop Ayarları (`UNI-T UTD2152S-E`)

| Parametre | Cetvel Çıkışı Kanalı | Noise Kanalı | Not |
|---|---|---|---|
| **Coupling** | **DC** | **DC** (+ uygun ofset) *(gerekirse ayrıca AC testi)* | DC coupling seviye kaymalarını ve kopmaları korur. AC coupling yalnızca ek karşılaştırma kaydı olarak ayrıca alınmalıdır. |
| **Dikey Ölçek (V/div)** | **2 V/div** (0–10 V cetvel için) | **~200 mV/div** başlangıç | Noise kanalında clipping/kırpılma yoksa ve sinyal pencereye sığıyorsa daha hassas kademeye (`100 mV/div` / `50 mV/div`) inin. |
| **Timebase (Yatay)** | **50 ms/div** | **50 ms/div** | Tek karede `0,5 s` nominal pencere sağlar. |
| **Acquisition Mode** | **Normal Sampling** *(ve ayrı **Peak Detect** doğrulama kaydı)* | **Normal Sampling** *(ve ayrı **Peak Detect** doğrulama kaydı)* | İki modun sonuçları birbirine karıştırılmadan ayrı dosya olarak kaydedilmelidir. |
| **Average / Smoothing** | **Kapalı (OFF)** | **Kapalı (OFF)** | Ortalama alma ve yumuşatma kısa darbeleri ve kontak kesintilerini gizler. |
| **Bandwidth Limit & Prob** | Kayıtlı ve tutarlı (`Full` veya `20 MHz`, `1×` / `10×`) | Kayıtlı ve tutarlı (`Full` veya `20 MHz`, `1×` / `10×`) | Prob çarpanı cihaz menüsüyle fiziksel prob anahtarı arasında tutarlı olmalıdır. |

> **Kritik Kural:** Kayıt devam ederken (`Run/Record`) V/div, ofset, timebase veya bağlı test ürününü **değiştirmeyin**. Ayar değişikliği gerekiyorsa kaydı durdurup yeni dosya başlatın.

---

## 3. Önerilen Standart Çekim Akışı

1. **Ölçüm Sistemi Noise Tabanı Kontrolü:** Cetveli bağlamadan önce veya hareketsiz temiz referans direnç / kısa devre kontrol ölçümü alarak prob, düzenek ve hoparlör devresinin kendi gürültü tabanını (`Control Baseline`) ayrı `.REC` olarak kaydedin.
2. **Sabit Konum Kayıtları:** Cetveli sırasıyla **başlangıç**, **orta** ve **son** strok konumlarında sabit tutarak (hareketsiz) kısa kayıtlar alın.
3. **Düzenli İleri–Geri Strok Hareketleri:** Başlangıçtan sona birkaç tam ileri–geri hareketi sabit hızda ve akıcı biçimde kaydedin. Tekrarlayan noise olaylarının strok konumuyla ilişkisi bu kayıtta incelenir.

---

## 4. Dosya ve Kanıt Kaydetme Kontrol Listesi

- [ ] Orijinal ikili `.REC` dosyasını kaydedin (`Waveform Analyzer` için birincil kaynak).
- [ ] Mümkünse aynı oturumdan `.CSV` çıktısını da dışa aktarın (dönüşüm katsayılarını `1e-9 V` hassasiyette çapraz doğrulamak için).
- [ ] Osiloskop ekranındaki ayar çubuklarını (`V/div`, `Timebase`, `Coupling`, `Probe`, `Acquire`) gösteren fotoğraf/ekran görüntüsü alın.
- [ ] Ürünün ailesi, etkin stroku (`mm`), toplam direnci (`kΩ`), besleme gerilimi (`V`) ve hoparlör/yük bilgisini test notuna ekleyin.
