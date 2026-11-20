# Waveform Analyzer — Teknik Teslim ve Mimari Raporu

**Tarih:** 19 Kasım 2026  
**Sürüm:** v0.9.0 (Genel Kullanım Sürümü — Yapılandırılabilir Marka/Logo, Otomatik Rapor Doldurma, Seçilebilir Vektör A4 PDF, CI/Release Prod EXE)

---

## 1. Yönetici Özeti ve Kapsam

**Waveform Analyzer v0.9.0**, UNI-T `.rec` (ikili) ve `.csv` osiloskop kayıtlarını tamamen çevrimdışı ortamda incelemek, kanal bazlı sinyal kararlılığını ölçmek, yerel gürültü/sıçrama/kopma ve sağlam referans sapmalarını bulmak ve düzenlenebilir teknik inceleme PDF raporları üretmek için geliştirilmiş sıfır bağımlılıklı bir masaüstü ve tarayıcı aracıdır.

Uygulama; **modüler kaynak kod (`src/*`)**, her modern tarayıcıda çalışan **bağımsız çevrimdışı HTML** (`dist/Waveform_Analyzer.html` ve örnek kayıtsız üretim sürümü `dist/prod/Waveform_Analyzer.html`) ve hiçbir HTTP sunucusu, TCP portu veya harici DLL yönetimi gerektirmeyen **tek dosya Windows `.exe` uygulaması** (`dist/desktop/Waveform_Analyzer.exe` ve `--no-fixtures` üretim sürümü `dist/desktop-prod/Waveform_Analyzer.exe`) olarak paketlenmiştir.

---

## 2. Mimari Yapı ve Temel Özellikler

| Bileşen | Güncel Mimari Uygulama (v0.9.0) |
|---|---|
| **Kullanıcı Arayüzü ve Akış** | **3 Sekmeli Tek Pencere Düzeni (`İnceleme`, `Bulgular`, `Kayıt Bilgileri`)** ve **Modal Ayarlar (`⚙ Ayarlar`)**: Üst çubukta firma/marka başlığı veya çerçevesiz logo, orta alanda sekmeler, sağda dosya aç/ayarlar/kılavuz/TR-EN dil/tam ekran. Sekme/modal/tam-ekran geçişlerinde aktif zoom ve görünürlük korunur. |
| **Evrensel Kanal Rolleri** | `Otomatik Öneri`, **`Sabit / Gürültü Kanalı` (`DC / Noise Monitor`)**, **`Konum / Hareket Çıkışı` (`Position / Motion Output`)** ve **`Genel Sinyal` (`Generic Signal`)**. Sabit/Gürültü kanalı gerilimi hiçbir zaman milimetre konum hatasına dönüştürülmez. |
| **Analiz Motoru (Katman A/B/C)** | **Örtüşen Çok Ölçekli Pencereler (`W = 16, 64, 256`, kare içi sınırlı):** Kanal bazlı bağımsız otomatik tabanlar, kesin monoton `CH1/CH2 Tol (mV)` sabit havuzlu NMS taraması, kare sınırını aşmayan olay gruplandırma ve saf matematiksel Katman B sağlam referans karşılaştırması. |
| **Sağlam Referans Kütüphanesi** | Ayarlar Bölüm 2'de zorunlu tam sayı `Strok (mm)` ile 4 strok grubunda (`0–300`, `301–500`, `501–1250`, `1251 mm ve Üstü`) kalıcı yerel JSON deposu (`%LOCALAPPDATA%\WaveformAnalyzer\references.json` / `localStorage`), grup medyan ortalamaları, toplu `.json`/`.jsonl` içe-dışa aktarma ve tekil `.rec`/`.csv` içe aktarma onay kartı. |
| **Marka ve Rapor Başlığı** | Ayarlar Bölüm 3'te isteğe bağlı **Firma / Marka Adı**, **çerçevesiz logo yükleme** (PNG/SVG, `20–36 px` yükseklik ayarı, kare/yuvarlak logolar için firma adını yanında gösterme ve koyu logolar için isteğe bağlı açık zemin) ve **Üst Çubuk / PDF Başlık Rengi** seçimi (`%LOCALAPPDATA%\WaveformAnalyzer\brand.json` / `localStorage`). |
| **Otomatik Rapor ve Seçilebilir Vektör PDF** | `📑 Rapor Hazırla` boş açıldığında konumsal grupları, bağımsız bulguları, referans sapmalarını ve manuel işaretleri sınıflandırma/notlarıyla otomatik doldurur (`✨ Bulguları Otomatik Doldur`). Birleşik `Model / Seri` başlığı dosya adından otomatik dolar ve `XXXXX_Teknik_Rapor_TR.pdf` / `XXXXX_Technical_Report_EN.pdf` adını üretir. Masaüstü EXE doğrudan WebView2 **`CoreWebView2.PrintToPdfAsync`** ile, bağımsız HTML `window.print()` ile kesintisiz akışlı (~3 bulgu/sayfa) **seçilebilir/kopyalanabilir Türkçe UTF-8 vektör A4 PDF** üretir. |
| **Tek Dosya Masaüstü Dağıtım (`.exe`)** | `dist/desktop-prod/Waveform_Analyzer.exe` (`~1,88 MB`, `--no-fixtures`): Yönetilen WebView2 DLL'leri RAM'den (`AssemblyResolve`), gömülü HTML `WebResourceRequested` üzerinden RAM'den sunulur (0 TCP portu); yerel `WebView2Loader.dll` SHA-256 doğrulamasıyla `%LOCALAPPDATA%\WaveformAnalyzer\native\` dizinine açılır. |
| **Bütünleşik Kılavuz ve CI/Release** | `docs/manual/*` tek kaynağından derlenen çevrimdışı TR/EN kılavuz ve otomatik senkronize edilen `docs/OSCILLOSCOPE_TEST_GUIDE_*.md`. `.github/workflows/ci.yml` her push/PR'da Linux doğrulamasını + Windows `--no-fixtures` Prod EXE derlemesini çalıştırır ve `v*` etiketlerinde otomatik GitHub Release yayınlar. |

---

## 3. Sentetik Doğrulama Kayıtları (`fixtures/`)

Tüm açık kaynaklı doğrulama kayıtları deterministik olarak `scripts/generate-sample-fixtures.mjs` ile üretilir:

| Kayıt | Kare / Örnek | Özellik ve Regresyon Kapsamı |
|---|---|---|
| **`SAMPLE_CLEAN.rec`** | `36 kare` (`57.600` örnek/kn, `0` bayat slot) | F30→F31 ölçek geçişi (`1 → 2 V/div` sınır bayrağı), tek gerçek yüksek öncelikli darbe (**F24 `#981`, `600 mV`**), CH2 `0,08–9,92 V` düzgün süpürme, öz-referans `0` sapma. |
| **`SAMPLE_NOISY.rec`** | `24 geçerli kare` (`38.400` örnek/kn, `12` bayat slot yoksayılır) | Çoklu CH1 darbeleri (**F20 `#1541` `640 mV`**, F16 `#521` `560 mV`, F8/F12 `480 mV`, F14 geniş dalgalanma `400 mV`); `Tol 600 mV` → yalnızca F20 `#1541`, `Tol 700 mV` → `0` bulgu. |
| **`SAMPLE_FRAME1.csv`** | `1 kare` (`1.600` örnek/kn) | `SAMPLE_NOISY.rec` Kare 1 ile tüm `3.200` noktada `≤ 1e-9 V` çapraz doğrulama; tek karede güvenli `Genel Sinyal` rolü. |

---

## 4. Bağımlılıklar ve Sınırlamalar

- **Çalışma Zamanı:** Windows x64, yerleşik **.NET Framework 4.x (`v4.0.30319`)** ve **Microsoft Edge WebView2 Runtime (Evergreen x64)**.
- **Paket İçi Kütüphaneler:** `Plotly.js v3.3.1` (`third_party/plotly/`, MIT) ve `Microsoft.Web.WebView2 1.0.3856.49` (BSD-3-Clause) tamamen çevrimdışı gömülüdür; harici tüm ağ istekleri HTTP 403 ile engellenir.
- **Analiz Sınırları:** Yazılım otomatik sağlam/arızalı kararı vermez; nominal zaman ekseni kesintisiz fiziksel edinim kanıtı değildir; UNI-T `.REC` yapısı deneysel olarak çözümlenmiştir ve `Hantek DSO4072C` örnek dosya beklemede olarak işaretlidir; kare dalga / darbe enkoder analizi ayrı gelecek görev (`TASK-0013`) kapsamındadır.

---

## 5. Derleme ve Doğrulama Komutları

```powershell
# 1. Kanonik doğrulama (30 birim/regresyon/3,2M performans testi + Python fixture + ContextRail strict)
node scripts/verify.mjs

# 2. Tam (örnek kayıtlı) ve Üretim (--no-fixtures) HTML & tek dosya EXE derlemeleri
node scripts/build-bundle.js
node scripts/build-bundle.js --no-fixtures

# 3. Headless tarayıcı UI, marka/logo, otomatik rapor, vektör PDF & prod saflık testi
python tests/smoke-test.py

# 4. İzole klasörde tek-EXE, WebView2 PrintToPdfAsync, DevTools=False, 0 TCP portu & temiz kapanış testi
python tests/verify-desktop.py
```
