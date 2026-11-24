# Waveform Analyzer — Kurumsal Tanıtım ve Resimli Kullanım Kılavuzu

> **Örnek Kurumsal Senaryo:** **Meridyen Sensör & Test Lab** *(kurgusal tanıtım firması)*  
> **Sürüm:** **`v1.2.0`** *(Bulgu Fotoğrafı Kırpıcı & Alt Alta A4 PDF Raporu dahil)*  
> **Mimari:** %100 Çevrimdışı · Tek Dosya Windows Desktop `.EXE` (WinForms + WebView2) · Sıfır Kurulum · Sıfır İnternet / Sunucu Bağımlılığı

---

## İçindekiler

1. [Ürün Tanıtımı ve Temel Yaklaşım](#1-ürün-tanıtımı-ve-temel-yaklaşım)
2. [Ne Yapar / Ne Yapmaz (Mühendislik Sınırları)](#2-ne-yapar--ne-yapmaz-mühendislik-sınırları)
3. [Kurulumsuz Başlangıç ve Desteklenen Dosyalar](#3-kurulumsuz-başlangıç-ve-desteklenen-dosyalar)
4. [Sekme 1 — İnceleme Ekranı (Analog / Cetvel & Enkoder)](#4-sekme-1--inceleme-ekranı-analog--cetvel--enkoder)
   - [4.1 Ana Ekran Yerleşimi ve Araç Çubukları](#41-ana-ekran-yerleşimi-ve-araç-çubukları)
   - [4.2 Yakınlaştırma, A/B İmleç Ölçümü ve Bulgu Özet Kartı](#42-yakınlaştırma-ab-imleç-ölçümü-ve-bulgu-özet-kartı)
   - [4.3 Kare Dalga / Enkoder Modu ve A–B Darbe Sayacı](#43-kare-dalga--enkoder-modu-ve-ab-darbe-sayacı)
   - [4.4 Fare ve Klavye Kısayolları Tablosu](#44-fare-ve-klavye-kısayolları-tablosu)
5. [Sekme 2 — Bulgular, Strok Haritası ve Konumsal Gruplama](#5-sekme-2--bulgular-strok-haritası-ve-konumsal-gruplama)
6. [Sekme 3 — Kayıt Bilgileri ve Ham Örnek / ADC Denetçisi](#6-sekme-3--kayıt-bilgileri-ve-ham-örnek--adc-denetçisi)
7. [Ayarlar — Kurumsal Marka, Kanal Rolleri ve Referans Kütüphanesi](#7-ayarlar--kurumsal-marka-kanal-rolleri-ve-referans-kütüphanesi)
   - [7.1 Kurumsal Marka, Logo ve Adaptif Rapor Teması](#71-kurumsal-marka-logo-ve-adaptif-rapor-teması)
   - [7.2 İki Kategorili Sağlam Referans Kütüphanesi (Analog & Enkoder)](#72-iki-kategorili-sağlam-referans-kütüphanesi-analog--enkoder)
8. [Tek Tıkla Kanıt PNG, Bulgu Fotoğrafı Kırpıcı ve A4 PDF Raporu](#8-tek-tıkla-kanıt-png-bulgu-fotoğrafı-kırpıcı-ve-a4-pdf-raporu)
   - [8.1 Tek Sayfa Yüksek Çözünürlüklü Kanıt PNG](#81-tek-sayfa-yüksek-çözünürlüklü-kanıt-png)
   - [8.2 Dahili Çevrimdışı Bulgu Fotoğrafı Kırpıcı](#82-dahili-çevrimdışı-bulgu-fotoğrafı-kırpıcı)
   - [8.3 Rapor Hazırlama Penceresi](#83-rapor-hazırlama-penceresi)
9. [Gerçek Üretilmiş Örnek A4 PDF Raporları](#9-gerçek-üretilmiş-örnek-a4-pdf-raporları)
   - [9.1 Örnek Rapor 1 — 400 mm Lineer Cetvel (Analog + Referans + 2 Fotoğraf)](#91-örnek-rapor-1--400-mm-lineer-cetvel-analog--referans--2-fotoğraf)
   - [9.2 Örnek Rapor 2 — 24 V HTL Enkoder (Kayıp Darbe + Parazit + Optik Disk Fotoğrafı)](#92-örnek-rapor-2--24-v-htl-enkoder-kayıp-darbe--parazit--optik-disk-fotoğrafı)
10. [Teknisyen Hızlı Kontrol Listesi ve Sık Sorulan Sorular](#10-teknisyen-hızlı-kontrol-listesi-ve-sık-sorulan-sorular)
11. [Yol Haritası ve Planlanan Geliştirmeler](#11-yol-haritası-ve-planlanan-geliştirmeler)

---

## 1. Ürün Tanıtımı ve Temel Yaklaşım

**Waveform Analyzer**, lineer potansiyometre / cetvel (analog konum sensörleri) ve artımsal kare dalga / enkoder testlerinden alınan osiloskop kayıtlarını (`.REC` / `.CSV`) **%100 çevrimdışı** ortamda incelemek, referans kayıtlarla karşılaştırmak, fiziksel kontrol fotoğraflarıyla zenginleştirmek ve **kurumsal kimlikli tek ek A4 PDF teknik raporuna** dönüştürmek için geliştirilmiş masaüstü analiz aracıdır.

Bu kılavuzdaki tüm ekran görüntüleri ve örnek PDF raporları, kurgusal **`Meridyen Sensör & Test Lab`** firması için yapılandırılmış gerçek üretim sürümü üzerinden birebir alınmıştır.

### Temel Tasarım İlkeleri
- **Sıfır Kurulum, %100 Çevrimdışı:** Tek bir Windows `.EXE` dosyası olarak çalışır; internete bağlanmaz, yerel HTTP sunucusu açmaz, verileri bilgisayar dışına çıkarmaz.
- **Ham Veri Dokunulmazlığı:** Kaynak `.REC` / `.CSV` dosyaları asla değiştirilmez. Ham ADC kodları, kare sınırları ve ölçüm çözünürlüğü (LSB) olduğu gibi korunur; kareler arası yapay enterpolasyon yapılmaz.
- **Otomatik Hüküm Vermeme İlkesi:** Yazılım hiçbir zaman otomatik *"SAĞLAM / ARIZALI"* kararı üretmez. Şüpheli elektriksel bölgeleri mühendis/teknisyen için önceliklendirir; son teknik değerlendirme her zaman uzmana aittir.
- **Tek Ek Profesyonel Raporlama:** Osiloskop grafikleri, istatistik özeti, strok inceleme haritası, kırpılmış fiziksel saha fotoğrafları ve teknisyen değerlendirmesi tek bir aranabilir/kopyalanabilir A4 PDF belgesinde birleşir.
- **Çift Dil (TR / EN):** Üst çubuktaki dil menüsü tüm arayüzü, eksenleri, bulgu özetlerini, yardım kılavuzunu ve PDF raporlarını yakınlaştırma durumunu bozmadan anında Türkçe veya İngilizceye çevirir.

---

## 2. Ne Yapar / Ne Yapmaz (Mühendislik Sınırları)

| Kategori | Waveform Analyzer **Ne Yapar?** | Waveform Analyzer **Ne Yapmaz?** |
|---|---|---|
| **Veri Okuma** | UNI-T UTD2152S-E ikili `.REC` kayıtlarını (1.000 kare / 3,2 milyon örneğe kadar) ve standart `.CSV` dosyalarını açar; bayat/boş kare yuvalarını güvenle ayıklar. | Kaynak `.REC`/`.CSV` dosyalarını değiştirmez, `.CSV` dosyaları için sahte ham ADC kodu üretmez. |
| **Analog / Cetvel Analizi** | Sabit/Gürültü kanalında ham blok P5–P95 & tepe darbe analizini, Konum/Cetvel kanalında eğimden arındırılmış dalgalanma ve tahmini strok (`%` / `mm`) konumunu hesaplar. | Sabit/Gürültü kanalının mV dalgalanmasını doğrulanmamış transfer fonksiyonuyla `mm` konum hatasına çevirmez. Ölçülmemiş (gri) strok bölgelerini sağlıklı varsaymaz. |
| **Kare Dalga / Enkoder** | 5 V TTL / 24 V HTL tek kanal veya A/B kuadratür sinyallerde kayıp darbe, parazit/sıçrama, duty kayması, plato çınlaması, takılı seviye ve A/B faz yön/uyumsuzluk kontrolü yapar; A–B imleç aralığındaki gözlenen darbeleri sayar. | Segmente `.REC` kareleri arasındaki osiloskop kör süresini (dead-time) tahmin edemez; bu nedenle tüm kayıt boyunca mekanik toplam PPR/tur doğrulaması iddia etmez. |
| **Referans Karşılaştırması** | **Analog (4 strok grubu)** ve **Kare Dalga / Enkoder** kategorilerinde ayrı sağlam referans kütüphanesi tutar; saf matematiksel sapmaları mor renkle işaretler. | Analog cetvel referansını enkoder kaydına (veya tam tersini) zorla uygulamaz; kategori uyumsuzluğunda açık uyarı verir. |
| **Karar & Raporlama** | Seçilebilir metinli A4 PDF teknik rapor, 1 sayfa kanıt PNG ve kırpılmış bulgu fotoğrafları üretir. | Otomatik "Geçti / Kaldı" (Pass/Fail) ürün hükmü üretmez; rapor değerlendirme alanı varsayılan olarak *"Değerlendirme yapılmadı"* başlar. |

---

## 3. Kurulumsuz Başlangıç ve Desteklenen Dosyalar

1. **Çalıştırma:** `Waveform_Analyzer.exe` dosyasına çift tıklayın (Windows 10/11 üzerinde kurulum gerektirmez).
2. **Dosya Açma (3 Yol):**
   - Sağ üstteki **`📂 Dosya Aç`** butonuna tıklayarak `.REC` veya `.CSV` seçin,
   - Dosyayı doğrudan uygulama penceresinin üzerine **sürükleyip bırakın**,
   - Veya `.REC`/`.CSV` dosyasını doğrudan `Waveform_Analyzer.exe` simgesinin üzerine sürükleyin.
3. **Kayıt Yapısı:**
   - **UNI-T `.REC`:** Çoklu kare (ör. 24–1.000 kare × 1.600 örnek/kanal), ham 8-bit ADC kodu, otomatik dikey ölçek (`V/div`) ve kare geçiş takibi.
   - **`.CSV`:** İki kanallı gerilim tablosu (ör. tek kare veya derin bellek kaydı).

> **İpucu:** En kaliteli ölçüm için osiloskop kurulumu, prob bağlantısı ve örnekleme ayarları [OSCILLOSCOPE_TEST_GUIDE_TR.md](../OSCILLOSCOPE_TEST_GUIDE_TR.md) dosyasında ve uygulama içindeki **`?`** Yardım penceresinde ayrıntılı olarak yer alır.

---

## 4. Sekme 1 — İnceleme Ekranı (Analog / Cetvel & Enkoder)

### 4.1 Ana Ekran Yerleşimi ve Araç Çubukları

![Sekme 1 — Ana İnceleme Ekranı (400 mm Analog Cetvel)](assets/01_genel_gorunum_analog.png)

**Üst Kurumsal Çubuk (Koyu Lacivert Alan):**
- **Sol:** Kurumsal logo (**Meridyen Sensör & Test Lab**) + `Waveform Analyzer` başlığı + dosya durum rozeti (`Çalışma Dosyası`).
- **Orta (3 Ana Sekme):** `📊 İnceleme` · `🔎 Bulgular (sayı rozeti)` · `📋 Kayıt Bilgileri`.
- **Sağ:** `📂 Dosya Aç`, `⚙ Ayarlar`, `?` (Dahili Çevrimdışı Kullanım Kılavuzu), `🌐 TR / EN` dil seçici ve `⛶` Tam Ekran tuşu.

**İkinci Satır (Analiz & Gezinme Araç Çubuğu):**
- **`⟲ Tüm Kayıt` (`R`)** ve **`↕ Oto Y` (`F`)**: Tüm zaman eksenine döner veya görünür sinyale dikey ekseni otomatik sığdırır.
- **`V/div` Ölçeği (`5 mV/div` – `10 V/div`)**: Yalnızca 10 karelik ekran görüntüsünü ölçekler ve görünür sinyali ortalar; ölçüm verisini **asla değiştirmez**.
- **`Mod: Analog ↔ Enkoder`**: Açılan kayda göre otomatik seçilir; istenildiğinde tek tıkla diğer moda geçilebilir.
- **`Alt Grafik: Dalgalanma ↔ Sıçrama`** *(Enkoder modunda `Plato (mV)`)*: Alt grafikte yerel P5–P95 dalgalanmayı, ani sıçramaları veya dijital plato çınlamasını izler.
- **`Strok (mm)` / `CH1 Tol (mV)` / `CH2 Tol (mV)`**: Değer yazılıp `Enter` veya mavi `↵` ile onaylandığında yeşil **`✓`** durumuna geçer; üzerine gelindiğinde çıkan kırmızı **`✕`** ile tek tıkla temizlenir.
- **`Oto: Hassas / Dengeli / Yüksek Eşik`**: Manuel tolerans girilmediğinde otomatik adaptif tarama hassasiyetini belirler (manuel Tol aktifken yanında sönük *Manuel* bilgisi görünür).
- **`İmleç A` / `İmleç B` / `✕`**, **`◀ Bulgu` / `Bulgu ▶`**, **`📌 İşaretle`** ve **`📤 Dışa Aktar ▾`**.

**Grafik Alanı ve 4'lü Lejant Düğmesi:**
- Üst grafik **tek ortak Y ekseninde** CH1 (mavi) ve CH2 (turuncu) sinyallerini gösterir.
- Grafik sağ üstündeki **`Şüpheliler`**, **`Referanslar`**, **`İşaretler`** ve **`Kare Sınırları`** tuşlarıyla her katman bağımsız açılıp kapatılabilir.
- Kanal adına (ör. `CH1`) **tek tık** kanalı gizler/gösterir; **çift tık** tek kanalı yalıtır.

---

### 4.2 Yakınlaştırma, A/B İmleç Ölçümü ve Bulgu Özet Kartı

![Yakınlaştırılmış Bulgu, A/B İmleçleri ve Özet Kartı](assets/02_yakinlastirma_imlec_ve_bulgu_karti.png)

- **`◀ Bulgu` / `Bulgu ▶`** tuşlarına basıldığında veya grafikteki herhangi bir kırmızı/turuncu/mor/sarı banda tıklandığında grafik o bölgeye otomatik yakınlaşır ve üstte **Bulgu Özet Kartı** açılır.
- **Bulgu Özet Kartı:** Öncelik/sınıf rozeti (ör. mor `Referans Sapması`), tahmini strok konumu (`%97.5–99.2 / 390.2–396.7 mm`), ölçülen sapma (`440 mV · 11.0 LSB`), tabana göre ayrışma oranı (`3.67×`), ham kare/örnek izlenebilirliği (`Kare 6, #385–704`), serbest **İnceleme Notu** alanı ve **`📋 Rapora Ekle`** butonu yer alır.
- **A / B Ölçüm İmleçleri:**
  - `Shift + Tık` (veya `İmleç A` butonu) ile **A imleci** (mavi), `Alt + Tık` (veya `İmleç B` butonu) ile **B imleci** (mor) en yakın gerçek örneğe kilitlenir.
  - Canlı şerit anında **`A` ve `B` gerilimini**, eşzamanlı **`Strok (% / mm)`** konumunu, **`ΔV (V, mV, LSB)`** farkını ve nominal **`Δt (ms)`** süresini gösterir.

---

### 4.3 Kare Dalga / Enkoder Modu ve A–B Darbe Sayacı

![Kare Dalga / Enkoder Modu (24 V HTL A/B Kuadratür) ve A-B Darbe Sayacı](assets/03_enkoder_modu_ve_darbe_sayaci.png)

Kare dalga / artımsal enkoder kaydı açıldığında yazılım **`Mod: Enkoder`** durumuna otomatik geçer:
- **Dijital Sinyal Özeti:** Kanal şeridinde her iki kanal için ray aralığı (`0.00–24.00 V`), gözlenen toplam darbe sayısı (`192 darbe`), doluluk oranı (`Duty %50.0`), mantık platosu dalgalanması (`Plato 0 mV`) ve A/B kuadratür faz yönü (`A önde (~90°)`) anında okunur.
- **Alt Grafik (`Plato mV`):** Normal 0↔24 V geçiş kenarlarını sahte gürültü olarak işaretlemez; yalnızca üst/alt mantık platolarındaki çınlama, sıçrama ve kayıp darbe bozulmalarını izler.
- **6 Özel Dijital Bulgu Sınıfı:** Kayıp Darbe / Uzamış Periyot, Parazit Darbesi / Kenar Sıçraması, Doluluk Oranı (Duty) Kayması, Plato Çınlaması / Taşma, Sabit Seviyede Takılma ve Kuadratür A/B Faz Uyumsuzluğu.
- **A–B Darbe Sayacı:** İmleç A ve B yerleştirildiğinde canlı şeritte iki imleç arasındaki histerezis doğrulanmış darbe sayısı görünür — yukarıdaki örnekte Kare 4 içindeki kayıp darbe nedeniyle **`Darbe: CH1 4 / CH2 5`** farkı doğrudan yakalanmıştır.
- **Özel Enkoder Gezinmesi:** Düz fare tekerleği yalnızca **yatay (X)** yakınlaştırma yapar; sol sürükleme **tam boy yatay zaman şeridi** seçer (böylece 5 V / 24 V ray sınırları dağılmaz). İhtiyaç hâlinde `Ctrl+Tekerlek`, `Oto Y` ve `V/div` tamamen serbesttir.

---

### 4.4 Fare ve Klavye Kısayolları Tablosu

| Girdi / Kısayol | Analog Modda Davranış | Enkoder Modunda Davranış |
|---|---|---|
| **Fare Tekerleği (Yukarı / Aşağı)** | İmleç merkezli oransal **X + Y** zoom (`1/1.2 ↔ 1.2`) | İmleç merkezli **yalnızca yatay X** zoom (rayları korur) |
| **`Shift` + Tekerlek** | Yalnızca yatay **X** zoom | Oransal **X + Y** zoom |
| **`Ctrl` + Tekerlek** | İmlecin bulunduğu panelde yalnızca dikey **Y** zoom | İmlecin bulunduğu panelde yalnızca dikey **Y** zoom |
| **Orta Tuş Basılı Sürükle** | X ve aktif panel Y ekseninde doğrudan gezinme (**Pan**) | X ve aktif panel Y ekseninde doğrudan gezinme (**Pan**) |
| **Sol Tuş Sürükle** | Dikdörtgen **Kutu Zoom** | Tam boy **Yatay Zaman Şeridi** seçimi (yalnızca X) |
| **Çift Tıklama (Grafik İçi)** | Tüm kayıt X + Otomatik Y ölçek | Tüm kayıt X + Otomatik Y ölçek |
| **`Shift + Tık` / `Alt + Tık`** | A İmleci / B İmleci yerleştirme | A İmleci / B İmleci yerleştirme (+ A–B Darbe Sayımı) |
| **`←` / `→` \| `Shift + ←` / `→`** | Önceki/Sonraki blok \| Önceki/Sonraki kare | Önceki/Sonraki blok \| Önceki/Sonraki kare |
| **`↑` / `↓` \| `F` \| `R` \| `ESC`** | Yatay yaklaş/uzaklaş \| Oto Y \| Tüm Kayıt \| Kapat | Yatay yaklaş/uzaklaş \| Oto Y \| Tüm Kayıt \| Kapat |

---

## 5. Sekme 2 — Bulgular, Strok Haritası ve Konumsal Gruplama

![Sekme 2 — Yatay Strok İnceleme Haritası ve Birleşik Bulgular Tablosu](assets/04_bulgular_strok_haritasi.png)

**1. Yatay Strok İnceleme Haritası (Üst Panel):**
- Konum / Hareket Çıkışı geriliminden türetilen ölçüm kapsamını tek satırda görselleştirir:
  - **Açık Mavi:** Ölçüm sırasında gerçekten taranmış strok bölgesi.
  - **Gri:** Ölçülmemiş strok aralığı (*kesinlikle sağlıklı kabul edilmez*).
  - **Kırmızı / Turuncu Bantlar:** Öncelikli veya tekrarlayan elektriksel inceleme bölgeleri (`2×` gibi tekrar etiketli).
  - **Kesikli Turuncu Çerçeve:** Kullanıcı özel `Vmin–Vmax` girmediyse bunun gözlenen alt–üst gerilimden türetilmiş *Geçici Gözlenen Aralık* olduğunu açıkça belirtir.

**2. Konumsal İlişkili Olay Grupları:**
- İleri/geri taramalarda aynı strok aralığında tekrarlayan olayları otomatik olarak tek grupta toplar (ör. `%96.7–99.2 strok / 386.9–396.7 mm (2 olay · 2 geçiş)`). Kartlara tıklayarak ilgili bölgeye gidebilir veya doğrudan rapora ekleyebilirsiniz.

**3. Birleşik İnceleme Bölgeleri Tablosu (3 Renkli Katman Mimarisi):**
- 🟣 **Mor (`Referans Sapması` — Katman B):** Aktif sağlam referans profiline veya Grup Ortalamasına (`301–500 mm Grup Ortalaması`) göre belirgin ayrışan bölgeler.
- 🔴 / 🟠 **Kırmızı & Turuncu (`Yüksek / Orta Öncelik` — Katman A/C):** Kaydın kendi tabanına veya girilen `Tol (mV)` eşiğine göre tespit edilen ani darbe, gürültü kümesi, kontak basamağı veya dijital enkoder bulguları.
- 🟡 **Sarı (`Manuel İşaret`):** Teknisyenin `📌 İşaretle` ile kendi eklediği bölge/nokta notları (sınıflandırma seçimi ve `Sil` düğmesi destekler).
- **Hızlı İşlemler:** Üstten Kaynak/Renk, Öncelik, Kanal ve Bulgu Türüne göre filtreleyin; satır içi **İnceleme Notu** yazın; **`İncele`** ile grafiğe atlayın; **`+ Rapor`** ile rapora ekleyin; **`⬇ Not / Bulgu CSV İndir`** ile tabloyu dışa aktarın.

---

## 6. Sekme 3 — Kayıt Bilgileri ve Ham Örnek / ADC Denetçisi

![Sekme 3 — Kayıt Bilgileri ve Ham Örnek / ADC Denetçisi](assets/05_kayit_bilgileri_ham_adc.png)

Mühendislik doğrulaması ve ham veri izlenebilirliği için tasarlanmış sekmedir:
- **Üst 5 Özet Kartı:**
  1. **Kayıt Kaynağı & Kimlik:** Dosya adı, tür (`.REC`/`.CSV`), SHA-benzeri parmak izi ve yuva kapasitesi (`1000 slot`).
  2. **Kare / Örnek Sayısı:** Geçerli kare sayısı, kanal başına toplam örnek ve alt grafik blok boyutu (`64 nokta`).
  3. **Nominal Süre vs REC Zaman Sayacı:** Nominal ekran süresi, cihaz zaman sayacı aralığı, medyan kare arası Δt ve CH2–CH1 başlangıç ofseti.
  4. **Ölçüm Çözünürlüğü ve Kanal Rolleri:** Her kanalın gerçek LSB adımı (`40 mV/adım`, `80 mV/adım`) ve aktif rolleri.
  5. **Çift Sırası Gözlemi (Kare 1):** İkili örnek çiftlerindeki sıralama istatistiği (ham sıranın değiştirilmediğinin kanıtı).
- **Ham Örnek ve ADC Denetçisi:**
  - Her kareyi tek parça hâlinde 64 satırlık sayfalarla (`1, 2, 3 …`) gösterir.
  - **`☑ Yalnızca yüksek sapmalı örnekler`** açıldığında aktif `CH1/CH2 Tol` (veya `Oto`) eşiğine göre yalnızca sapmalı örnekler süzülür ve **`◀ Kare` / `Kare ▶`** tuşları temiz kareleri otomatik atlayarak doğrudan bulgulu karelere gider.
  - Satır sonundaki **`A` / `B`** tuşları sekmeden çıkmadan imleç bırakır; satıra tıklandığında ise doğrudan **Sekme 1** grafiğinde o örneğe odaklanılır.

---

## 7. Ayarlar — Kurumsal Marka, Kanal Rolleri ve Referans Kütüphanesi

### 7.1 Kurumsal Marka, Logo ve Adaptif Rapor Teması

![Ayarlar — Kurumsal Marka, Logo, Tema ve Kanal Rolleri](assets/06_ayarlar_marka_ve_roller.png)

**`⚙ Ayarlar` → 1. Marka ve Rapor Teması** altında yazılım kendi kurumunuza göre saniyeler içinde özelleştirilir (yerel diskte kalıcı saklanır):
- **Firma / Marka Adı:** Opsiyonel olarak girilir (ör. `Meridyen Sensör & Test Lab`); üst çubuk ve PDF altbilgisinde `Waveform Analyzer` ile birlikte görünür.
- **Logo Yükleme (`PNG` / `SVG`):** Şeffaf arka planlı yatay (`~2.5:1 – 4:1`) logo önerilir. **Logo Yüksekliği (`20–36 px`)** sürgüsü canlı önizleme verir; koyu/açık başlık rengiyle karışmaması için logoya otomatik ince dış kontur uygulanır. Kare logolarda *"Logo yanında firma adını göster"*, kontrast gerekiyorsa *"Logo arkasına kontrast zemin ekle"* seçenekleri açılabilir.
- **Üst Çubuk ve Rapor Teması:** Hazır kurumsal renk paleti veya özel renk/HEX/ekran damlalığı ile seçilen renge göre metin ve kontrol kontrastı WCAG standardına göre otomatik **Koyu Tema / Açık Tema** olarak ayarlanır.
- **2. Kanal Rolleri:** CH1 ve CH2 için `Otomatik Öneri`, `Sabit / Gürültü Kanalı`, `Konum / Hareket Çıkışı`, `Kare Dalga / Enkoder` veya `Genel Sinyal` rolleri birbirinden tamamen bağımsız seçilebilir (ör. CH1 Enkoder + CH2 Analog hibrit testler desteklenir).

---

### 7.2 İki Kategorili Sağlam Referans Kütüphanesi (Analog & Enkoder)

Sağlam ürün kayıtlarınızı bir kez referans olarak kaydedip sonraki tüm test kayıtlarını bunlarla otomatik karşılaştırabilirsiniz. Kütüphane fiziksel olarak iki ayrı kategori sekmesine ayrılır:

**A) Analog / Cetvel (4 Strok Akordiyonu ve Grup Ortalaması):**

![Ayarlar — Analog Sağlam Referans Kütüphanesi ve Grup Ortalaması](assets/07_ayarlar_referans_analog.png)

- Kayıtlar zorunlu tamsayı **Strok (`mm`)** bilgisine göre otomatik olarak 4 katlanabilir gruba yerleşir: **`0 – 300 mm`**, **`301 – 500 mm`**, **`501 – 1250 mm`** ve **`1251 mm ve Üstü`**.
- Aynı strok grubunda 2 veya daha fazla sağlam kayıt biriktiğinde yazılım otomatik olarak bir **`Grup Ortalaması`** (medyan referans) satırı oluşturur; tek tıkla **`Ortalamayı Kullan`** seçilerek tüm ürün ailesine karşı karşılaştırma yapılabilir.
- Her satırda **`Adlandır`**, **`Dışa Aktar`** ve **`Sil`** işlemleri ile üstte **`📂 İçe Aktar (.json / .rec / .csv)`** ve **`💾 Toplu JSON Dışa Aktar`** bulunur.

**B) Kare Dalga / Enkoder (Strok Gerektirmez):**

![Ayarlar — Kare Dalga / Enkoder Sağlam Referans Sekmesi](assets/08_ayarlar_referans_enkoder.png)

- Enkoder kayıtları için strok (`mm`) zorunluluğu kalkar; yazılım otomatik olarak gerilim ray sınıfını (`5 V TTL` / `24 V HTL`), doluluk oranını (`Duty %50.0`), mantık platosu gürültü tabanını (`Plato P95 / Maks mV`) ve A/B faz açısını (`~90°`) saklar.
- Bir analog kayıt açıkken enkoder referansı seçili kalırsa yazılım yanlış hesap yapmaz; *"Referans kategorisi kayıtla uyuşmuyor"* uyarısıyla kullanıcıyı korur.

---

## 8. Tek Tıkla Kanıt PNG, Bulgu Fotoğrafı Kırpıcı ve A4 PDF Raporu

### 8.1 Tek Sayfa Yüksek Çözünürlüklü Kanıt PNG

İnceleme sekmesindeki **`📤 Dışa Aktar ▾`** menüsünden (`Görünür Aralığı PNG Kaydet`, `Seçili Bölgeyi PNG Kaydet`, `Tüm Kaydı PNG Kaydet`, `Seçili Bölgeyi PDF Kaydet`) mevcut yakınlaştırmayı bozmadan beyaz zeminli, kurumsal başlıklı, teknik özet kutulu **1 sayfalık yüksek çözünürlüklü kanıt görseli** üretilir:

![1 Tıkla Dışa Aktarılan Yüksek Çözünürlüklü Teknik Kanıt PNG](assets/11_ornek_kanit_png.png)

---

### 8.2 Dahili Çevrimdışı Bulgu Fotoğrafı Kırpıcı

Teknisyen, rapor penceresindeki herhangi bir bulgu kartında **`📷 Fotoğraf Ekle`** tuşuna basıp fiziksel inceleme fotoğrafını (`.JPG`, `.PNG`, `.WebP`, `.BMP`) seçtiğinde dahili çevrimdışı kırpıcı açılır:

![Dahili Çevrimdışı Bulgu Fotoğrafı Kırpıcı](assets/09_fotograf_kirpici_modal.png)

- **3 Yan Yana Sabit Oran Tuşu:** A4 PDF düzeninin bozulmaması için yalnızca 3 temiz en-boy oranı sunulur — **`4:3 Standart`** (`1040×780`), **`16:9 Geniş`** (`1120×630`) ve **`1:1 Kare`** (`840×840`).
- **Kolay Kadrajlama:** Fotoğrafı fareyle sürükleyerek konumlandırın; fare tekerleği veya kaydırıcı ile (`1.00× – 5.00×`) yakınlaştırın; gerekirse **`↻ 90° Döndür`** veya **`↺ Sıfırla`** kullanın.
- **Otomatik Düşük Kayıplı Dengeli Sıkıştırma:** Kullanıcıyı teknik sıkıştırma ayarlarıyla yormadan arka planda yüksek netlikli dengeli JPEG sıkıştırma (`≤240 KB` hedef) uygular ve sağ üstte canlı boyut tasarrufunu gösterir (ör. `1040×780 px · 101 KB → ~60 KB (-%41)`).
- İsteğe bağlı **Fotoğraf Alt Yazısı** girip **`✓ Tamam`** tuşuna basmanız yeterlidir.

---

### 8.3 Rapor Hazırlama Penceresi

![Rapor Hazırlama Penceresi — Bulgu Kuyruğu ve Ekli Fotoğraflar](assets/10_rapor_hazirlama_penceresi.png)

- **`📑 Rapor Hazırla`** ilk kez açıldığında kuyruk boşsa **`✨ Bulguları Otomatik Doldur`** otomatik devreye girerek konumsal grupları, tekil bulguları, referans sapmalarını ve manuel işaretleri sırayla listeler.
- **Üst Alanlar:**
  - **Teknik Personel Değerlendirmesi:** Varsayılan `Değerlendirme yapılmadı`; isteğe göre `Uygun`, `Uygun değil` veya `Ek inceleme gerekli` seçilir.
  - **Model / Seri No:** Otomatik olarak dosya adından dolar; ör. `MRD-L400-2026-0412` yazıldığında PDF dosya adı otomatik `MRD-L400-2026-0412_Teknik_Rapor_TR.pdf` olarak önerilir.
  - **İnceleyen Personel Adı** ve **Teknik Değerlendirme Notu**.
- **Her Bulgu Kartı:** İsteğe bağlı bulgu notu + fotoğraf küçük önizlemesi (`✂ Düzenle` aynı oturumdaki orijinal fotoğraftan kayıpsız yeniden kırpma açar, `🔄 Değiştir` yeni fotoğraf seçer, `✕` kaldırır) + `Kaldır`.
- **`📄 PDF Rapor Oluştur`:** Masaüstü EXE içinde doğrudan yerel WebView2 motoruyla **aranabilir/kopyalanabilir vektör metinli A4 PDF** (`Sayfa X / Y` altbilgili) kaydeder.

---

## 9. Gerçek Üretilmiş Örnek A4 PDF Raporları

Aşağıdaki iki tam teknik rapor, kurgusal **Meridyen Sensör & Test Lab** markasıyla doğrudan **Waveform Analyzer** tarafından üretilmiştir.

### 9.1 Örnek Rapor 1 — 400 mm Lineer Cetvel (Analog + Referans + 2 Fotoğraf)

- **Tam PDF Dosyası:** [MRD-L400-2026-0412_Analog_Cetvel_Teknik_Rapor_TR.pdf](ornek-raporlar/MRD-L400-2026-0412_Analog_Cetvel_Teknik_Rapor_TR.pdf) *(4 sayfa · 1,02 MB · 6 bulgu + 2 kırpılmış saha fotoğrafı + 301–500 mm Grup Ortalaması referansı)*

**Sayfa 1 — Kurumsal Başlık, Ürün/Kayıt Özeti, Genel Dalga Formu, Stabilite Tablosu ve Strok Haritası:**

![Örnek Analog Rapor — Sayfa 1](assets/12_ornek_rapor_analog_s1.png)

**Sayfa 2 — Bulgu #1 (16:9 M12 Konnektör Fotoğrafı) ve Bulgu #2 (4:3 Karbon Şerit Aşınma Fotoğrafı) Alt Alta Tam Genişlikte Yerleşim:**

![Örnek Analog Rapor — Sayfa 2](assets/13_ornek_rapor_analog_s2.png)

> **Dikkat Çeken Yerleşim Avantajı:** Her bulguda yakınlaştırılmış dalga formu grafiği tam sayfa genişliğinde okunaklılığını kaybetmeden üstte yer alır; kırpılmış saha fotoğrafı ve alt yazısı hemen altında ortalanmış çerçevede konumlanır ve bir A4 sayfaya **2 fotoğraflı bulgu** yarım boşluk bırakmadan tam sığar.

---

### 9.2 Örnek Rapor 2 — 24 V HTL Enkoder (Kayıp Darbe + Parazit + Optik Disk Fotoğrafı)

- **Tam PDF Dosyası:** [MRD-ENC24-2026-0891_Enkoder_Teknik_Rapor_TR.pdf](ornek-raporlar/MRD-ENC24-2026-0891_Enkoder_Teknik_Rapor_TR.pdf) *(3 sayfa · 658 KB · 24 V HTL A/B kuadratür darbe/duty/faz özeti + 3 dijital bulgu + 1:1 optik kod diski fotoğrafı)*

**Sayfa 1 — 24 V HTL A/B Kuadratür Genel Görünümü ve Darbe / Duty / Faz Özeti:**

![Örnek Enkoder Rapor — Sayfa 1](assets/14_ornek_rapor_enkoder_s1.png)

**Sayfa 2 — Bulgu #1 (Kare 4 Kayıp Darbe + 1:1 Optik Disk Fotoğrafı) ve Bulgu #2 (Kare 8 Kenar Paraziti):**

![Örnek Enkoder Rapor — Sayfa 2](assets/15_ornek_rapor_enkoder_s2.png)

---

## 10. Teknisyen Hızlı Kontrol Listesi ve Sık Sorulan Sorular

### 5 Adımda Standart İnceleme Akışı
1. **Aç:** `.REC` veya `.CSV` dosyasını pencereye sürükleyip bırakın.
2. **Parametre Gir (Analog ise):** Üst ikincil çubukta ürünün **Strok (`mm`)** değerini yazıp `Enter` ile onaylayın (yeşil `✓`). Varsa müşteri/ürün **CH1/CH2 Tol (`mV`)** sınırını girin.
3. **Referans Seç (İsteğe Bağlı):** `⚙ Ayarlar → 3. Sağlam Referans Profilleri` altından uygun strok grubu ortalamasını veya enkoder referansını aktif edin.
4. **İncele & Doğrula:** `◀ Bulgu / Bulgu ▶` ile öncelikli bölgeleri gezin; A/B imleçleriyle `ΔV`, `Δt`, `mm` veya darbe sayısını ölçün; gerekirse `Sekme 3` üzerinden ham ADC kodlarını teyit edin.
5. **Raporla:** `📑 Rapor Hazırla` → seri numarası ve değerlendirme notunu yazın → ilgili bulgulara **`📷 Fotoğraf Ekle`** ile kırpılmış fiziksel fotoğraf ekleyin → **`📄 PDF Rapor Oluştur`** ile tek dosya olarak paylaşın.

### Sık Sorulan Sorular
- **Ayarlarım, logom ve sağlam referanslarım bilgisayar kapatılınca silinir mi?**  
  Hayır. Masaüstü EXE sürümünde marka ayarları `%LOCALAPPDATA%\WaveformAnalyzer\brand.json`, referans kütüphanesi ise `%LOCALAPPDATA%\WaveformAnalyzer\references.json` dosyasında çevrimdışı olarak saklanır. Başka bir bilgisayara aktarmak için *Toplu JSON Dışa Aktar / İçe Aktar* kullanabilirsiniz.
- **Fotoğraf eklediğimde PDF boyutu aşırı büyür mü?**  
  Hayır. Dahili kırpıcı her fotoğrafı seçilen orana göre yeniden boyutlandırıp düşük kayıplı dengeli JPEG (`≤240 KB`) olarak sıkıştırır; 2 fotoğraflı çok sayfalı teknik raporlar tipik olarak `0,7 – 1,1 MB` civarında kalır ve e-posta ile rahatça gönderilir.
- **Neden Sabit/Gürültü kanalında `mm` hatası yazmıyor?**  
  Sabit/Gürültü kanalındaki mV dalgalanması test düzeneğinin kuplaj katsayısına bağlıdır ve doğrulanmış bir transfer fonksiyonu olmadan milimetreye çevrilmesi yanıltıcı olur. Eşdeğer `mm` dalgalanması yalnızca Konum/Hareket Çıkışı kanalı için hesaplanır.
- **Strok haritasındaki gri alanlar ne anlama gelir?**  
  Ölçüm kaydı boyunca cetvelin o konum aralığından geçmediğini gösterir. Gri alanlar *"sorunsuz"* olarak değil, *"ölçülmemiş"* olarak değerlendirilmelidir.

---

## 11. Yol Haritası ve Planlanan Geliştirmeler

1. **Hantek Osiloskop Dosya Desteği (`TASK-0014` — Yakın Dönem Tek Format Kısıtı):**  
   Mevcut sürümde doğrulanmış dosya desteği UNI-T `.REC` ve `.CSV` formatlarını kapsar. Gerçek Hantek osiloskop (ör. DSO4072C / DSO4000 serisi) kayıt dosyaları temin edildiğinde başlık, ölçek ve kanal eşzamanlılığı doğrulanarak yeni sürümde doğrudan desteklenecektir.
2. **Bilgisayara Doğrudan Yayın Yapan Cihazlarla Canlı Veri Alımı (`TASK-0021` — İleri Dönem Araştırma):**  
   Mevcut çevrimdışı Windows (WinForms + WebView2) masaüstü mimarisi korunarak (yerel HTTP sunucusu veya bulut olmadan) iki olası entegrasyon yolu belirlenmiştir:
   - **Sürücüsüz LAN SCPI (Masaüstü Osiloskoplar):** Ethernet destekli Rigol / Siglent / Keysight / Tektronix / yeni UNI-T osiloskoplardan harici sürücü kurmadan saf TCP soket üzerinden tek tıkla ikili dalga formu çekme.
   - **Kesintisiz USB Akış Cihazları (PicoScope / USB-Ethernet DAQ):** PicoScope SDK, LabJack veya endüstriyel DAQ kartları üzerinden PC belleğine kareler arası kör süre olmadan kesintisiz veri akışı sağlayarak hem tam strok süpürmelerini hem de gerçek mekanik enkoder PPR/tur sayımını doğrulama (test bilgisayarında opsiyonel cihaz sürücüsü ile).
   - **Klasör İzleme (Watch Folder):** Osiloskop PC yazılımlarının otomatik kaydettiği `.REC`/`.CSV` dosyalarını anında açma.
   - **Canlı Yayın Sırasında Otomatik Ham Kayıt:** Bağlı cihazdan canlı akış alınırken ham dalga formu ve kalibrasyon bilgileri yerel diske kayıpsız olarak otomatik kaydedilecek; böylece her test oturumu sonradan tekrar açılabilir ve PDF raporuna izlenebilir kanıt olarak aktarılabilir.

