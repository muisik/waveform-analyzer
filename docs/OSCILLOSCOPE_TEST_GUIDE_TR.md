# Osiloskop Ölçüm ve Kayıt Kılavuzu (TR)

> **DURUM / NOT:** Bu doküman uygulamadaki yerleşik kılavuz (`docs/manual/*`) ile tek kaynaktan otomatik senkronize edilmektedir. Doğrulanmış üretim kalite limiti değil, başlangıç ölçüm ve kayıt prosedürüdür.

---
## Ortak Topraklama Güvenliği

- Osiloskoplarda kanalların referans toprakları şase üzerinden birbirine bağlıdır (izole giriş değildir). Prob toprak klipslerini test düzeneğine bağlarken aynı güvenli referans noktasını koruyun.

## 3. Standart Test Düzeneği ve Kanal Rolleri

> Mevcut çalışma varsayımımız laboratuvar veya servis test düzeneğinin geçerli ve karşılaştırılabilir ölçümler ürettiğidir. Ancak düzeneğin iç elektronik devresi ve transfer fonksiyonu uygulama tarafından doğrulanmamıştır. Bu kılavuz mevcut test makinesi bağlantılarını değiştirmeyi gerektirmez.

### Sabit / Gürültü (DC / Noise Monitor) Kanalı

- **Karakteristik:** Genellikle sabit bir DC çalışma noktası etrafında seyreden, test düzeneği veya yükselteç tarafından üretilen gürültü/stabilite sinyali.
- **Saha Kullanımı:** Teknik servis ve üretim personeli bu sinyaldeki düzensizlikleri osiloskopta izleyebilir veya hoparlörlü test düzeneklerinde dinleyebilir.
- **İncelenen Durumlar:** Sinyal kalınlığı, ani sıçramalar, seviye kayması, bölgesel kararsızlıklar ve tekrarlayan olay kümeleri.
- **Önemli Kısıt:** Ölçülen gerilim doğrudan sensörün mekanik konum hatası değildir ve milimetre cinsinden konum hatasına çevrilmez.

### Konum / Hareket Çıkışı (Position / Motion Output) Kanalı

- **Karakteristik:** Sensörün veya lineer transdüserin mekanik hareketine bağlı olarak tam çıkış aralığında (ör. 0–10 V) değişen gerilim sinyali.
- **İncelenen Durumlar:** Hareket eğilimi, yön değişimi eğriliği, temas kopması/basamaklar, çıkış düzgünlüğü ve strok bilgisi girilmişse tahmini strok konumu.

### Kare Dalga / Enkoder (Square Wave / Pulse Encoder) Kanalı

- **Karakteristik:** 5 V TTL, 24 V HTL vb. iki seviyeli dijital darbe dizisi veya iki kanallı A/B 90° kuadratür enkoder çıkışı.
- **İncelenen Durumlar:** Kayıp darbe / uzamış periyot, dar parazit darbesi (glitch), doluluk oranı (duty) kayması, geçiş kenarları hariç plato çınlaması/taşması, sabit seviyede takılma ve A/B 90° faz kayması.
- **Önemli Kısıt:** Enkoder voltajı mm konumuna çevrilmez; üst şeritteki darbe sayısı yalnızca yakalanan karelerin içindeki gözlenen darbe toplamıdır (A ve B kanalını kıyaslamak için idealdir, tam tur/PPR toplamı değildir).

Kanal numaraları (CH1/CH2) ve grafik renkleri (mavi/turuncu) sabit rol tanımı değildir. Uygulama veriden otomatik rol önerisi üretir; farklı sinyaller için Ayarlar → 2. Kanal Rolleri bölümünden veya üstteki Mod anahtarından geçiş yapılabilir.

---

## 4. Genel Ölçüm Önerileri

> Bunlar genel saha test alışkanlıklarına dayanan başlangıç ölçüm önerileridir; doğrulanmış zorunlu üretim kalite limitleri değildir.

### Genel İnceleme ve Hassas İnceleme Ölçekleri

- **Genel İnceleme — Noise Kanalı:** 1 V/div yaygın kullanılan başlangıç dikey ölçeğidir.
- **Genel İnceleme — Position Output:** Tüm hareket aralığını kırpılmadan gösterecek şekilde ayarlanmalıdır; 0–10 V çıkışlarda 2 V/div uygun başlangıç seçeneğidir.
- **Hassas İnceleme — Noise Kanalı:** Cihazın desteklediği 100–300 mV/div civarındaki daha hassas ölçekler kullanılabilir (mevcut üretim testlerinde daha hassas ölçekler de kullanılabilmektedir).
- **DC Ofset Doğrulaması:** Hassas kademeye inildiğinde DC ofset uygun ayarlanmalı ve sinyalin üstten/alttan kırpılmadığı (ADC doyumuna girmediği) doğrulanmalıdır.

### Kayıt Sırasında Dikkat Edilecek Noktalar

- **Mevcut Test Makinesi:** Mevcut test makinesini ve normal bağlantılarını değiştirmeden kullanın.
- **Hareket Profili:** Cetveli normal test yöntemine uygun ileri-geri hareket ettirin; mümkünse düzenli birkaç tam strok hareketi kaydedin ve gerekirse sabit konumda ayrı kayıt alın.
- **Ayar Sabitliği:** Kayıt devam ederken ürünü değiştirmeyin ve osiloskop ayarlarıyla (V/div, ofset, timebase) oynamayın.
- **Gürültüyü Gizleyen Ayarlar:** Kısa darbeleri ve gürültüyü gizleyebilecek averaging / smoothing özelliklerini kapalı tutun.
- **Metadata ve Dürüstlük:** Edinim modu (Normal vs Peak Detect), coupling, prob katsayısı, timebase ve bant genişliğini mümkün olduğunca not edin. Uygulama dosya başlığından okuyabildiği alanları otomatik kullanır; okunamayan bilgileri tahmin ederek kesin değer gibi sunmaz.

---

## 5. Osiloskop Cihaz Profilleri

> Osiloskop yönergeleri genişletilebilir cihaz profilleri şeklinde tutulur. Yeni bir osiloskop modeli eklendiğinde kılavuzun geri kalanını yeniden yazmaya gerek kalmadan buraya profil olarak eklenir.

| Cihaz | İlgili Ürün | Destek Durumu | Desteklenen Formatlar | Referans |
| --- | --- | --- | --- | --- |
| UNI-T UTD2152S-E | Lineer Potansiyometrik Cetvel Testleri | Doğrulandı — Mevcut REC ve CSV örnekleri üzerinden test edilmiştir | .REC (4.208.032 bayt ikili), .CSV (UTD2152S-E veri aktarımı) | UNI-T UTD2152S-E User Manual, REV.2, Section 12.3 & 13.2 |
| Hantek DSO4072C | MLI / MPS Test Düzeneği | Doğrulanmadı — Orijinal kayıt dosyası bekleniyor (Uyumluluk henüz test edilmedi) | Format doğrulanması bekleniyor (CSV / Waveform dışa aktarma) | Hantek DSO4000 Series User Manual, Save/Recall and Utility Sections |

---

## 5.1 UNI-T UTD2152S-E

> UNI-T UTD2152S-E — Lineer Potansiyometrik Cetvel Testleri | Destek Durumu: Doğrulandı — Mevcut REC ve CSV örnekleri üzerinden test edilmiştir

| Özellik | Bilgi |
| --- | --- |
| Marka / Model | UNI-T UTD2152S-E |
| İlgili Ürün Ailesi | Lineer Potansiyometrik Cetvel Testleri |
| Destek Durumu | Doğrulandı — Mevcut REC ve CSV örnekleri üzerinden test edilmiştir |
| Desteklenen Formatlar | .REC (4.208.032 bayt ikili) · .CSV (UTD2152S-E veri aktarımı) |
| Üretici Kılavuzu Referansı | UNI-T UTD2152S-E User Manual, REV.2, Section 12.3 & 13.2 |

### Tam waveform kaydı (.REC) — Tercih edilen yöntem

1. Osiloskopa USB flash bellek takın.
2. Normal lineer potansiyometrik cetvel test düzeneğini kullanın.
3. Normalde kullanılan iki kanalı da (Noise Monitor ve Position Output) aktif tutun.
4. Ön panelde UTILITY menüsünü açın.
5. Waveform Record / Recording fonksiyonuna girin.
6. Kayıt işlemini başlatın.
7. Cetveli normal inceleme yöntemindeki gibi ileri-geri hareket ettirin.
8. Yeterli test süresinden sonra kaydı durdurun.
9. Kayıt menüsündeki Access/Save bölümünden tam waveform kaydını USB belleğe kaydedin.
10. Oluşturulan orijinal .REC dosyasını bilgisayara alın.

> Mümkün olduğunda yaklaşık 1–2 dakikalık test kaydı hedeflenebilir; cihazın kare kapasitesini ve gerçek kayıt davranışını dikkate alın.

> UNI-T UTD2152S-E kullanıcı kılavuzunun 13.2 bölümünde waveform kayıt kapasitesi en fazla 1.000 kare olarak belirtilmektedir.

### CSV dışa aktarma (.CSV) — Yardımcı yöntem

1. USB belleğin takılı olduğundan emin olun.
2. STORAGE menüsünü açın.
3. Type bölümünden Data File seçin.
4. USB depolama ve dosya adı seçeneklerini kontrol edin.
5. Save işlemini gerçekleştirin.

> CSV dosyası gerilim dönüşümünün çapraz doğrulanması (≤ 1e-9 V eşleşmesi) ve mevcut dalga formunun incelenmesi için kullanılabilir.

> UYARI: CSV dışa aktarmanın bütün REC geçmişini içerdiğini varsaymayın. Mevcut örnekler kapsamında yalnızca tek karelik (1.600 noktalı) CSV verisi elde edilmiştir.

### Gönderilecek Dosyalar ve Koruma

- Her iki kanalı içeren orijinal .REC kaydı.
- Varsa aynı oturuma ait .CSV dosyası.
- Cihazın otomatik oluşturduğu diğer dosyalar.
- Gerektiğinde cihaz ayarlarını gösteren ekran görüntüsü.

Orijinal dosyalar dönüştürülmemeli, düzenlenmemeli veya yeniden örneklenmemelidir. Mümkünse cihazın oluşturduğu orijinal dosya adları korunmalıdır.

### Doğrulanmış Özellikler

- **✓:** 4.208.032 baytlık 1.000 slotlu .REC ikili yapısı ve validFrameCount ile eski (stale) slotların ayrıştırılması.
- **✓:** Her iki kanalda ham uint8 ADC kodları, V/div ölçeği, ofset kodu ve uint64 zaman sayaçlarının korunması.
- **✓:** Aynı oturuma ait örnek .REC ve .CSV karşılaştırmasında tüm 3.200 noktada ≤ 1e-9 V fiziksel gerilim dönüşümü doğrulaması.

### Bilinen Sınırlamalar

- REC formatı eldeki örneklerden çözümlenmiştir; tüm firmware, prob veya ayar kombinasyonları için resmi üretici spesifikasyonu değildir.
- 504 baytlık blok başlığındaki tüm alanlar ve ardışık örneklerin min/max çifti olup olmadığı henüz kesinleşmemiştir.
- Kareler arası ~397 ms sayaç farkına karşın 0,5 s nominal pencere süresinin kesin kesintisiz edinim anlamı saha üreteciyle doğrulanmamıştır.

---

## 5.2 Hantek DSO4072C

> Hantek DSO4072C — MLI / MPS Test Düzeneği | Destek Durumu: Doğrulanmadı — Orijinal kayıt dosyası bekleniyor (Uyumluluk henüz test edilmedi)

| Özellik | Bilgi |
| --- | --- |
| Marka / Model | Hantek DSO4072C |
| İlgili Ürün Ailesi | MLI / MPS Test Düzeneği |
| Destek Durumu | Doğrulanmadı — Orijinal kayıt dosyası bekleniyor (Uyumluluk henüz test edilmedi) |
| Desteklenen Formatlar | Format doğrulanması bekleniyor (CSV / Waveform dışa aktarma) |
| Üretici Kılavuzu Referansı | Hantek DSO4000 Series User Manual, Save/Recall and Utility Sections |

### Beklenen saha test prosedürü (ön saha ölçüm talimatına dayalı)

1. Osiloskopa USB flash bellek takın.
2. Normal MLI veya MPS test düzeneğini kullanın.
3. A kanalını osiloskobun waveform veya CSV dışa aktarma işleviyle kaydedin.
4. Aynı test yöntemini B kanalı için tekrarlayın.
5. Her iki testte de sensörü normal inceleme yöntemine uygun şekilde ileri-geri hareket ettirin.
6. A ve B kanal dosyalarını ayrı ayrı USB belleğe kaydedin.
7. Cihazın otomatik oluşturduğu diğer yardımcı dosyaları da koruyun.

> Hantek DSO4000 serisi kılavuzunda SAVE/RECALL menüsünde CSV kaydetme ve kaynak olarak CH1/CH2 seçme özelliği yer alır; UTILITY menüsünde ise waveform kaydetme seçenekleri açıklanır.

> Cihaz üzerindeki gerçek menü isimleri ve oluşturulan dosya formatları saha üzerinden doğrulanmalıdır.

> KRİTİK NOT: A ve B kanallarının ayrı testlerde kaydedilmesi eşzamanlı iki kanal kaydı anlamına gelmez. Bu tür dosyalarda doğrulanmamış kanal korelasyonu veya zaman eşleştirmesi yapılmaz.

### Geliştirme ve Parser Yol Haritası

1. Doğrulanmış örnek dosyalar ulaştığında dosya başlığı ve birim ölçekleri incelenecektir.
2. Doğrulanan format için ayrı Hantek parser modülü ve regresyon testleri eklenecektir.

> Örnek kayıtlar ulaşmadan Hantek desteği uygulamada doğrulanmış olarak gösterilmez.

### Gönderilecek Dosyalar ve Koruma

- A kanalı orijinal waveform dosyası.
- B kanalı orijinal waveform dosyası.
- Cihaz tarafından otomatik oluşturulan ek dosyalar.
- Gerektiğinde osiloskop ayarlarının ekran görüntüsü.

Örnek dosyalar üzerinde manuel düzenleme veya Excel ile yeniden kaydetme yapılmadan ham haliyle paylaşılmalıdır.

### Doğrulanmış Özellikler

- **✓:** Henüz doğrulanmış özellik yok (örnek kayıt bekleniyor).

### Bilinen Sınırlamalar

- Orijinal kayıt dosyaları henüz alınmadığından parser ve analiz uyumluluğu doğrulanmamıştır.
- Tek tek ayrı koşularda alınan A ve B kayıtları eşzamanlı kanal senkronizasyonu sağlamaz.

---

## 8. Ne Yapıyoruz / Ne Yapamıyoruz? — Sınırlar

> Bu yazılım %100 çevrimdışı çalışan bir osiloskop kayıt inceleme ve teknik raporlama aracıdır. Teknik değerlendirme sırasında aşağıdaki kapsam ve fiziksel ölçüm sınırlarını mutlaka göz önünde bulundurun.

### Yapabildikleri (Kapsam İçi)

- **Ham Veri Koruyarak İnceleme:** UNI-T .REC (1.000 kareye / 3,2 milyon örneğe kadar) ve fiziksel birimli .CSV kayıtlarını kaynak dosyayı değiştirmeden, sahte ADC kodu veya yapay ara değer üretmeden açar ve inceler.
- **Analog Stabilite ve Referans Karşılaştırması:** Kare içi yerel dalgalanmayı (P5–P95 ve P-P), ani sıçramaları, kontak kopmalarını, noise kümelerini, seviye kaymalarını ve ADC doyumunu ayırır; yumuşak yön değişimlerini hata sanmaz; Konum / Hareket Çıkışı için tahmini strok konumu (% / mm) çıkarır ve kayıtlı sağlam referans profilleriyle kıyaslar.
- **Kare Dalga / Enkoder Analizi (Kare İçi):** 5 V TTL / 24 V HTL kare dalgalarda kayıp darbe, dar parazit (glitch), doluluk oranı (duty) kayması, kenarlar hariç plato çınlaması/taşması, sabit seviyede takılma ve iki kanallı A/B 90° faz kaymasını kare sınırları içinde yakalar; CH1 ve CH2 gözlenen darbe sayılarını yan yana karşılaştırmayı sağlar.
- **İzlenebilir Kanıt ve Seçilebilir Vektörel PDF:** Yüksek çözünürlüklü PNG / 1 sayfalık kanıt PDF, ham/not CSV çıktısı ve metni kopyalanabilir A4 teknik inceleme raporu üretir (marka/logo ve Koyu/Açık üst tema özelleştirmesiyle).

### Yapamadıkları ve Fiziksel Sınırlar (Kapsam Dışı)

- **.REC Karelerini Kesintisiz Birleştiremez:** UNI-T .REC modu kesintisiz veri kaydedici değil, kare kare seri çekim (1.600 örnek/kare) yapan bir donanım kaydıdır. Hızlı zaman tabanında kareler arasında donanım ölü zamanı (dead time) vardır ve aradaki darbeler dosyada hiç yoktur; yavaş zaman tabanında (~50 ms/div) kareler kaba zaman damgasıyla üst üste biner ve kör birleştirme yapay sıçrama veya enkoder periyot kayması üretir. Gerçek kesintisiz zaman ekseni gerektiğinde tek parça derin hafıza .CSV (veya kesintisiz USB logic analyzer / streaming osiloskop) kullanılmalıdır.
- **Gözlenen Darbe Sayısı ≠ Gerçek Toplam PPR / Tur Sayısı:** Üst şeritteki darbe toplamı yalnızca yakalanan karelerin içindeki kenarları sayar (A ile B kanalını kıyaslamak için kullanılır). Katalog PPR / RPM doğrulaması, Z (Index) kanalı eşleştirmesi ve frekans uzayı FFT jitter spektrumu yapılmaz.
- **Otomatik Sağlam / Arızalı Kararı Vermez:** Adaptif analiz doğrulanmış ürün kabul kriterlerinin yerine geçmez; yazılım otomatik kalite/garanti kararı üretmez ve PDF raporlarında değerlendirme varsayılan olarak "Değerlendirme yapılmadı" başlar.
- **Mekanik Lineerite Ölçmez ve Noise/Enkoderi mm'ye Çevirmez:** Eşdeğer mm dalgalanması yalnızca Konum / Hareket Çıkışı kanalında yaklaşık lineer gerilim ölçeklemesidir; mutlak mekanik lineerite değildir ve Sabit / Gürültü veya Enkoder kanallarına asla uygulanmaz.
- **Ölçülmeyen Strok Bölgelerini Sağlıklı Saymaz:** Strok haritası ve raporlar yalnızca ölçülen kapsamı gösterir; kayıt sırasında gidilmeyen bölgeler gri kalır ve sağlıklı varsayılmaz.
- **Nominal Zaman Ekseni, Frekans ve Hız Sınırı:** REC karelerinin nominal gösterim süresi (0,5 s/kare) kesintisiz fiziksel edinim süresi değildir; kareler arası kesin frekans (Hz) veya mekanik hız (mm/s) hesaplanamaz. Ham örnek çiftlerinin min/max zarfı olup olmadığı ve test düzeneğinin iç noise devresi transfer fonksiyonu yazılım tarafından doğrulanmamıştır.
- **Canlı USB Bağlantısı ve Hantek Desteği:** Osiloskoba doğrudan USB üzerinden bağlanmaz. UNI-T UTD2152S-E .REC ve standart .CSV doğrulanmıştır; Hantek (DSO4072C / DSO4000) örnek dosyaları henüz teslim alınmadığından doğrulanmamıştır.
