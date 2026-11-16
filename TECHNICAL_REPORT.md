# Waveform & Adaptive Stability Analyzer — Teknik Teslim ve Mimari Raporu

**Tarih:** 16 Kasım 2026  
**Sürüm:** v2.1.0 (Saha Testi Sürümü — Metrik Tutarlılığı, Robust Konum/Geçiş Düzeltmesi, Kanıt PNG & Teknik Rapor PDF)

---

## 1. Yönetici Özeti ve Çözülen Problem

Teknik servis ve test laboratuvarlarında doğrusal potansiyometrik sensörlerin UNI-T UTD2152S-E osiloskobuyla kaydedilen `.rec` ve `.csv` çıkışlarını 2–5 dakikalık servis inceleme hedefi içinde hızlı ve güvenilir biçimde değerlendirmek için **Waveform Analyzer v2.0** geliştirilmiştir.

Uygulama; **modüler kaynak kod (`src/*`)**, her tarayıcıda çalışan **bağımsız çevrimdışı HTML** (`dist/Waveform_Analyzer.html` ve örnek kayıtsız üretim sürümü `dist/prod/Waveform_Analyzer.html`) ve hiçbir HTTP sunucusu, TCP portu, harici tarayıcı süreci veya harici DLL yönetimi gerektirmeden tek bir dosya olarak dağıtılabilen **tek dosya Windows `.exe` uygulaması** (`dist/desktop/Waveform_Analyzer.exe` ve `--no-fixtures` üretim sürümü `dist/desktop-prod/Waveform_Analyzer.exe`) olarak paketlenmiştir.

---

## 2. Mimari Yapı ve Temel Güncellemeler (v1.1 → v2.0)

| Bileşen | v1.1 Durumu | v2.0 Güncel Uygulama |
|---|---|---|
| **Kullanıcı Arayüzü ve Akış** | Genişletilebilir alt gelişmiş çekmece + tek sayfa tabloları vardı. | **3 Sekmeli Tek Pencere Düzeni (`İnceleme`, `Bulgular`, `Kayıt Bilgileri`)** ve **ayrı Modal Ayarlar Penceresi (`⚙ Ayarlar`)**: Gelişmiş çekmece kaldırıldı. Varsayılan açılış ekranı maksimum boyutlu senkronize iki grafik, kompakt kanal özeti ve hızlı bulgu gezinmesine ayrıldı. Sekme/modal/tam-ekran geçişlerinde zoom durumu ve kanal görünürlüğü korunur. |
| **Kanal Rolleri ve Terminoloji** | `Besleme / Sabit Referans` ve `Cetvel Çıkışı` isimlendirmesi kullanılıyordu; eşdeğer mm hesaplanırken iki kanal arasında rol kısıtı yoktu. | Terminoloji **`Noise Kanalı`** ve **`Cetvel Çıkışı`** olarak güncellendi. Otomatik rol tespiti ve manuel seçim korundu; elektriksel transfer fonksiyonu doğrulanmadığı için **`Noise Kanalı` gerilimi hiçbir zaman konum hatasına (`mm`) dönüştürülmez**. |
| **Analiz Motoru (Katman A/B/C)** | Tek 64 noktalık blok taraması, bitişik blokları ayrı satır üretme ve `pairSpread` tetiklemeli `<1.0×` (`0,91×`, `0,94×`) yanlış kalınlaşma raporları. | **Örtüşen Çok Ölçekli Pencereler (`W = 16, 64, 256`, kare içi sınırlı):** `(kanal, rol, aktif mV/LSB adımı, hareket rejimi)` bazlı sağlam medyan/MAD referansları. Katman A (kayıt içi adaptif), Katman B (doğrulanmış sağlam referans profili karşılaştırması — `src/model/profiles.js`), Katman C (isteğe bağlı ürün toleransı). |
| **Olay Gruplandırma ve Strok İlişkilendirme** | Bitişik bloklar ayrı ayrı 155 adaya kadar bölünüyordu. | Aynı kare içinde örtüşen/yakın olaylar (sinyal sessiz tabana dönmediyse) tek **İnceleme Bölgesi** altında birleştirilir; kare sınırları asla birleştirilmez. `Noise` anomalileri eşzamanlı `Cetvel Çıkışı` gerilim bölgesine göre gruplanarak tekrarlayan tahmini strok bölgesi olarak sunulur (eşzamanlılık/yön belirsizliği açıkça belirtilir). |
| **Fare ve Grafik Etkileşimleri** | Standart Plotly scroll/drag kullanılıyordu. | Özel deterministik fare denetleyicisi: **Tekerlek** imleç merkezli oransal X+Y zoom (**`1/1.2` ↔ `1.2` tam matematiksel tersi**), **`Shift+Tekerlek`** sadece X, **`Ctrl+Tekerlek`** sadece Y (alt/üst bağımsız), **Orta Tuş sürükle** tarayıcı autoscroll'suz pan, **Sol sürükle** kutu zoom, **Çift Tık** otomatik ölçek, **Yarı saydam bölge bandı tıklaması** yakınlaştırma. |
| **Masaüstü Dağıtım (`.exe`)** | `dist/desktop/` yanında 3 harici WebView2 DLL dosyası kopyalanıyordu. | **Tek Dosya EXE (`dist/desktop/Waveform_Analyzer.exe`, `1,86 MB`; `--no-fixtures` üretim `dist/desktop-prod/Waveform_Analyzer.exe`, `1,76 MB`):** Yönetilen DLL'ler RAM'den yüklenir (`AssemblyResolve`), doğal `WebView2Loader.dll` SHA-256 doğrulamasıyla yerel önbellekten pinlenir. Varsayılan son kullanıcı modunda `DevTools`, sağ-tık ve view-source kısayolları kapalıdır. |
| **Bütünleşik Kılavuz ve Ölçüm Rehberi** | Ayrı dış doküman olarak tutuluyordu. | **Bütünleşik Çevrimdışı Modal Kılavuz (`📖 Kılavuz / Help`):** `docs/manual/*` (`oscilloscopes.js`, `sections.js`, `compiler.js`) tek kaynağından derlenip hem EXE'ye hem HTML'e gömülür. Sol bölüm menüsü, kaydırılabilir sağ içerik, TR/EN dil değiştirme, zoom/kayıt durumunu koruyan `ESC`/kapatma ve genişletilebilir cihaz profilleri (`UNI-T UTD2152S-E` doğrulandı, `Hantek DSO4072C` örnek dosya beklemede işaretli) içerir; `docs/OSCILLOSCOPE_TEST_GUIDE_TR.md` ve `EN.md` build sırasında otomatik senkronize edilir. |
| **Pozisyon Bazlı Bulgular ve Strok Haritası** | Yalnızca ortalama Cetvel gerilimi ve ham voltaj bin'leri vardı. | **Robust Konum Tahmini ve Konumsal Gruplama ([position.js](src/analysis/position.js)):** `Position Output` üzerinde kare sınırını aşmayan `±5..±21` adaptif komşulukta Theil-Sen eğim ve IRLS kuadratik dönüş eğriliği tahmini, ayrı `Vmin`/`Vmax` (0–10/5/24 V vb.), ters strok, aralık dışı uyarı (kırpmasız), güvenilirlik sınıflandırması ve tekrarlayan geçişleri birleştiren katman 2 konumsal gruplar; `Bulgular` sekmesinde `%0–100` yatay **Strok İnceleme Haritası** (ölçülmeyen gri bölgeler sağlıklı varsayılmaz). |
| **Kanıt PNG ve Yarı Otomatik PDF Raporu** | Yalnızca ham kod/not CSV dışa aktarımı vardı. | **Çevrimdışı Kanıt ve Teknik Rapor ([evidence-export.js](src/export/evidence-export.js), [pdf-writer.js](src/export/pdf-writer.js)):** `İnceleme` sekmesinde `📤 Dışa Aktar` (Görünür/Seçili/Tüm PNG ve tek sayfalık Seçili PDF); `Bulgular` sekmesinde `Rapora Ekle` (olay, konumsal grup veya grafikteki manuel bölge) ve `📑 Rapor Hazırla` modalında TR/EN yarı otomatik PDF raporu (`Değerlendirme yapılmadı` varsayılanı, sıfır harici servis/internet, mevcut zoom değişmez). |

---

## 3. Eski (v1.1) vs Yeni (v2.0) Algoritma Karşılaştırması

Giderilen Bölüm 9 hataları:
1. **`< 1.0×` Yanlış Kalınlaşma Etiketleri:** `local_thickness_increase` artık sadece kendi karşılaştırma metriğinde gerçekten `> 1.35×..1.45×` (ve MAD Z-skoru + çözünürlük sınırı) aşıldığında tetiklenir (`0` adet `≤1.0×` hatası). `pairSpread` farkları artık `local_instability` kararı üretmez.
2. **Aktif Kalibrasyon ve CSV Çözünürlüğü:** Tüm analiz ve LSB hesapları aktif `frameConversionParams` kullanır; manuel kalibrasyon değişikliği her noktada tutarlı güncellenir. Başlığında çözünürlük olmayan CSV kayıtlarında `lsbEquivalent = null` bırakılır, hayali ADC adımı uydurulmaz.
3. **ADC Doyum Hesabı & Ölçek Tutarlılığı:** `adc_saturation` sapması `clipCount × stepMv` yerine gerçek kare gerilim aralığını raporlar. Fiziksel öncelik skoru doğrudan mV / %FS genliği ile hesaplanır; aynı fiziksel sapma farklı `V/div` ayarında keyfi şiddet sıçraması yaşamaz.

### Doğrulanmış Fixture Karşılaştırması

| Kayıt | v1.1 Aday Sayısı (`Sensitive` / `Balanced` / `Strict`) | v2.0 Bulgu Sayısı (`Sensitive` / `Balanced` / `Strict`) | Vaka Doğrulama Özeti (`Balanced`) |
|---|---|---|---|
| **`SAMPLE_CLEAN.rec`** | `22` / `6` / `1` | `12` *(1 öncelikli + 11 düşük)* / `12` *(1 öncelikli)* / `1` | **F46 #987** (89–94 kod, **480 mV · 6,0 LSB**) tek `high` bölge `#929–1024` olarak en üstte; F61→F62 (`2→1 V/div`, `1,262 s`) ayrı sınır bayrağı (`flags`); `0` adet `≤1.0×` hatası. |
| **`SAMPLE_NOISY.rec`** | `155` (`153 CH1, 2 CH2`) / `99` / `14` *(0.91×, 0.94× hatalı etiketler dahil)* | `49` *(37 öncelikli)* / `42` *(33 öncelikli, 134 tetik → 40 birleşik bölge)* / `41` *(12 yüksek)* | **F32 #1541** (`640 mV · 16,0 LSB` high), **F21 #465** (`560 mV · 14,0 LSB` high), **F8 #1459–1464** (`440 mV` **1 birleşik bölge `#1409–1472`**); CH2 tekrarlayan 1–2 LSB sadece `1 low` taban notu; `0` adet `≤1.0×` hatası. |
| **`SAMPLE_FRAME1.csv`** | Rol belirsiz (`unknown`) | `1 low` (`160 mV · 2,0 LSB`, başlık adımı `80 mV`) | Kısa tek karede güvenli `Bilinmiyor` rolü; çözünürlüğü eksik CSV testinde `lsbEquivalent = null` doğrulandı. |

> **Kısıtlama Notu:** Gerçek arızalı saha kayıtları henüz yetersiz olduğundan bulgular kesin arıza kararı değildir; sağlam referans profili ve ürün toleransları doğrulanana kadar yüksek öncelikli inceleme adaylarıdır.

---

## 4. Bağımlılıklar, Çalışma Zamanı Açılan Dosyalar ve Sınırlamalar

- **Çalışma Zamanı Bağımlılıkları:**
  - Windows (x64) ve işletim sisteminde yerleşik **.NET Framework 4.x (`v4.0.30319`)**.
  - **Microsoft Edge WebView2 Runtime (Evergreen x64):** Modern Windows 10/11 sistemlerde mevcuttur. Eksikse başlangıçtaki diyalog çevrimdışı kurucu (`MicrosoftEdgeWebView2RuntimeInstallerX64.exe`) seçme veya acil çevrimdışı HTML açma seçeneği sunar.
- **Paket İçi Açık Kaynak Kütüphaneler:**
  - `Microsoft.Web.WebView2` (`1.0.3856.49`, BSD-3-Clause) ve `Plotly.js` (`3.3.1`, MIT) tamamen çevrimdışı gömülüdür (harici CDN/HTTP isteği yok; tüm harici ağ istekleri HTTP 403 ile engellenir).
- **Tek Dosya EXE Davranışı ve Şeffaflık:**
  - Yönetilen DLL'ler (`Microsoft.Web.WebView2.Core.dll`, `Microsoft.Web.WebView2.WinForms.dll`) ve gömülü HTML (~5 MB GZip) çalışma anında yalnızca **RAM'den** yüklenir; diske kaynak HTML/JS yazılmaz.
  - Windows çekirdeği doğal C++ DLL (`WebView2Loader.dll`, 161 KB) yüklemesi için gerçek bir dosya yolu gerektirdiğinden EXE yanında `WebView2Loader.dll` bulunmadığında uygulama bu imzalı DLL'i SHA-256 doğrulamasıyla `%LOCALAPPDATA%\WaveformAnalyzer\native\1.0.3856.49-x64-<hash12>\WebView2Loader.dll` yoluna açarak `LoadLibrary` ile yükler.
  - WebView2 kullanıcı profili `%LOCALAPPDATA%\WaveformAnalyzer\WebView2Data` altında tutulur.
  - **Güvenlik Sınırı Kabulü:** Son kullanıcı arayüzünde DevTools, sağ-tık menüsü ve tarayıcı kaynak görüntüleme kısayolları kapalıdır; ancak tek dosya istemci tarafında çalıştığı için kararlı tersine mühendislik analizine karşı mutlak koruma sağlamadığı açıkça kabul edilmektedir.
- **Osiloskop Ölçüm Kılavuzları (Başlangıç Profili):**
  - Türkçe: [docs/OSCILLOSCOPE_TEST_GUIDE_TR.md](docs/OSCILLOSCOPE_TEST_GUIDE_TR.md)
  - İngilizce: [docs/OSCILLOSCOPE_TEST_GUIDE_EN.md](docs/OSCILLOSCOPE_TEST_GUIDE_EN.md)

---

## 5. Çalıştırma, Derleme ve Doğrulama Komutları

- **Tek Dosya EXE:** `dist/desktop/Waveform_Analyzer.exe` (örnek kayıtlı) veya `dist/desktop-prod/Waveform_Analyzer.exe` (`--no-fixtures`, üretim/boş başlangıç). Yanında DLL taşımadan tek başına çalışır.
- **Bağımsız HTML:** `dist/Waveform_Analyzer.html` ve `dist/prod/Waveform_Analyzer.html` (`--no-fixtures`).

```powershell
# 1. Birim, regresyon, sentetik stabilite, robust konum, konumsal gruplama, PDF/kanıt modelleri ve 3,2M nokta performans testleri (23 paket)
node tests/run-tests.js

# 2. Bağımsız Python fixture doğrulaması
python verify_fixtures.py

# 3. HTML ve tek dosya EXE paketlerini yeniden derleme (tam & üretim)
node scripts/build-bundle.js
node scripts/build-bundle.js --no-fixtures

# 4. Headless tarayıcı UI, strok haritası, konumsal grup, PNG/PDF rapor & ters fare etkileşim testleri
python tests/smoke-test.py

# 5. İzole klasörde tek-EXE, WebView2 PNG/PDF kanıt & rapor üretimi, DevTools=False, 0 TCP portu ve temiz WM_CLOSE testi
python tests/verify-desktop.py
```
