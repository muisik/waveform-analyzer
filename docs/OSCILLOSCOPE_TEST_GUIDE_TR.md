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

Kanal numaraları (CH1/CH2) ve grafik renkleri (mavi/turuncu) sabit rol tanımı değildir. Uygulama veriden otomatik rol önerisi üretir; farklı analog sinyaller için Ayarlar penceresinden "Genel Sinyal" veya ilgili kanal rolü manuel olarak seçilebilir.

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

## 8. Varsayımlar ve Bilinen Sınırlamalar

> Teknik değerlendirme sırasında aşağıdaki ölçüm ve analiz sınırlarını mutlaka göz önünde bulundurun:

- **Test Düzeneği:** Standart test düzeneğinin saha tecrübesine dayanarak geçerli ve karşılaştırılabilir sonuç ürettiği varsayılmaktadır.
- **Noise Devresi:** Noise ölçüm devresinin iç elektronik şeması ve kazancı / transfer fonksiyonu bilinmemektedir.
- **REC Format Kapsamı:** UNI-T .REC ikili yapısı eldeki örnekler üzerinden çözümlenmiştir.
- **Gerilim Dönüşümü:** Dönüşüm doğrulaması eldeki eşleşen REC ve CSV örnekleriyle sınırlıdır.
- **Zaman Ekseni:** REC karelerinin nominal gösterim süresi (0,5 s/kare) kesin kesintisiz fiziksel edinim süresi değildir.
- **Ardışık Çift Belirsizliği:** Ham örnek çiftlerinin min/max ekran zarfı olup olmadığı henüz kesinleşmemiştir.
- **Frekans ve Hız Sınırı:** Nominal zaman ekseninden kesin gürültü frekansı (Hz) veya gerçek mekanik hareket hızı (mm/s) ölçülemez.
- **Mekanik Lineerite Dışıdır:** Yazılım cetvelin mutlak mekanik lineeritesini ölçmez; hesaplanan eşdeğer konum dalgalanması gerçek mekanik hata ölçümü değildir.
- **Otomatik Kalite Kararı Yoktur:** Adaptif stabilite analizi, doğrulanmış ürün kabul kriterlerinin yerine geçmez; yazılım otomatik sağlam/arıza kararı üretmez ve PDF raporlarında varsayılan durum "Değerlendirme yapılmadı" olarak başlar.
- **Ölçülmeyen Strok Bölgeleri:** Strok haritası ve raporlar yalnızca Position Output sinyaliyle ölçülen kapsamı gösterir; kayıt sırasında gidilmeyen strok bölgeleri kesinlikle sağlıklı olarak işaretlenmez.
- **Hantek DSO4072C:** Hantek örnek dosyaları henüz teslim alınmadığından dosya desteği doğrulanmamıştır.
