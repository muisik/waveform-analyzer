/**
 * Extensible Oscilloscope Device Profiles Registry (docs/manual/oscilloscopes.js)
 *
 * Adding support notes or measurement procedures for a new oscilloscope model ONLY requires
 * appending a profile entry to `OSCILLOSCOPE_PROFILES`. Used as single source of truth for:
 *   1. Integrated offline User Manual modal inside HTML & single-file EXE
 *   2. Generated Markdown guides: docs/OSCILLOSCOPE_TEST_GUIDE_TR.md & docs/OSCILLOSCOPE_TEST_GUIDE_EN.md
 */

export const OSCILLOSCOPE_PROFILES = [
  {
    id: 'unit_utd2152se',
    brand: 'UNI-T',
    model: 'UTD2152S-E',
    productFamily: {
      tr: 'Lineer Potansiyometrik Cetvel Testleri',
      en: 'Linear Potentiometer Tests'
    },
    supportStatus: {
      code: 'verified_samples',
      tr: 'Doğrulandı — Mevcut REC ve CSV örnekleri üzerinden test edilmiştir',
      en: 'Tested — Verified against supplied REC and CSV sample captures'
    },
    supportedFormats: {
      tr: ['.REC (4.208.032 bayt ikili)', '.CSV (UTD2152S-E veri aktarımı)'],
      en: ['.REC (4,208,032-byte binary)', '.CSV (UTD2152S-E data export)']
    },
    preferredMethodTitle: {
      tr: 'Tam waveform kaydı (.REC) — Tercih edilen yöntem',
      en: 'Full waveform recording (.REC) — Preferred method'
    },
    preferredSteps: {
      tr: [
        'Osiloskopa USB flash bellek takın.',
        'Normal lineer potansiyometrik cetvel test düzeneğini kullanın.',
        'Normalde kullanılan iki kanalı da (Noise Monitor ve Position Output) aktif tutun.',
        'Ön panelde UTILITY menüsünü açın.',
        'Waveform Record / Recording fonksiyonuna girin.',
        'Kayıt işlemini başlatın.',
        'Cetveli normal inceleme yöntemindeki gibi ileri-geri hareket ettirin.',
        'Yeterli test süresinden sonra kaydı durdurun.',
        'Kayıt menüsündeki Access/Save bölümünden tam waveform kaydını USB belleğe kaydedin.',
        'Oluşturulan orijinal .REC dosyasını bilgisayara alın.'
      ],
      en: [
        'Insert a USB flash drive into the oscilloscope.',
        'Use the normal linear potentiometer test fixture.',
        'Keep both normally used channels (Noise Monitor and Position Output) active.',
        'Open the UTILITY menu on the front panel.',
        'Enter the Waveform Record / Recording function.',
        'Start recording.',
        'Move the potentiometer smoothly back and forth using your normal inspection method.',
        'Stop recording after sufficient test duration.',
        'Save the complete waveform recording to the USB drive via Access/Save in the Record menu.',
        'Collect the generated original .REC file.'
      ]
    },
    preferredNotes: {
      tr: [
        'Mümkün olduğunda yaklaşık 1–2 dakikalık test kaydı hedeflenebilir; cihazın kare kapasitesini ve gerçek kayıt davranışını dikkate alın.',
        'UNI-T UTD2152S-E kullanıcı kılavuzunun 13.2 bölümünde waveform kayıt kapasitesi en fazla 1.000 kare olarak belirtilmektedir.'
      ],
      en: [
        'When possible, aim for an approximately 1–2 minute test capture while accounting for the instrument frame capacity and actual recording behavior.',
        'Section 13.2 of the UNI-T UTD2152S-E User Manual specifies a maximum waveform record capacity of 1,000 frames.'
      ]
    },
    auxiliaryMethodTitle: {
      tr: 'CSV dışa aktarma (.CSV) — Yardımcı yöntem',
      en: 'CSV export (.CSV) — Auxiliary method'
    },
    auxiliarySteps: {
      tr: [
        'USB belleğin takılı olduğundan emin olun.',
        'STORAGE menüsünü açın.',
        'Type bölümünden Data File seçin.',
        'USB depolama ve dosya adı seçeneklerini kontrol edin.',
        'Save işlemini gerçekleştirin.'
      ],
      en: [
        'Verify that the USB flash drive is connected.',
        'Open the STORAGE menu.',
        'Select Data File under Type.',
        'Check USB storage destination and filename options.',
        'Execute Save.'
      ]
    },
    auxiliaryNotes: {
      tr: [
        'CSV dosyası gerilim dönüşümünün çapraz doğrulanması (≤ 1e-9 V eşleşmesi) ve mevcut dalga formunun incelenmesi için kullanılabilir.',
        'UYARI: CSV dışa aktarmanın bütün REC geçmişini içerdiğini varsaymayın. Mevcut örnekler kapsamında yalnızca tek karelik (1.600 noktalı) CSV verisi elde edilmiştir.'
      ],
      en: [
        'The CSV file can be used for cross-checking physical voltage conversion (≤ 1e-9 V verification) and inspecting the captured screen waveform.',
        'WARNING: Do not assume CSV export contains the entire REC frame history. In current sample captures, CSV only contains a single frame (1,600 points).'
      ]
    },
    filesToSend: {
      tr: [
        'Her iki kanalı içeren orijinal .REC kaydı.',
        'Varsa aynı oturuma ait .CSV dosyası.',
        'Cihazın otomatik oluşturduğu diğer dosyalar.',
        'Gerektiğinde cihaz ayarlarını gösteren ekran görüntüsü.'
      ],
      en: [
        'Original .REC recording containing both channels.',
        'Companion .CSV file from the same session, if available.',
        'Any auxiliary files automatically created by the scope.',
        'Screenshot/photo of oscilloscope settings when needed.'
      ]
    },
    preservationRule: {
      tr: 'Orijinal dosyalar dönüştürülmemeli, düzenlenmemeli veya yeniden örneklenmemelidir. Mümkünse cihazın oluşturduğu orijinal dosya adları korunmalıdır.',
      en: 'Original files must NOT be converted, edited, or resampled. Preserve original instrument-generated filenames whenever possible.'
    },
    verifiedCapabilities: {
      tr: [
        '4.208.032 baytlık 1.000 slotlu .REC ikili yapısı ve validFrameCount ile eski (stale) slotların ayrıştırılması.',
        'Her iki kanalda ham uint8 ADC kodları, V/div ölçeği, ofset kodu ve uint64 zaman sayaçlarının korunması.',
        'Aynı oturuma ait örnek .REC ve .CSV karşılaştırmasında tüm 3.200 noktada ≤ 1e-9 V fiziksel gerilim dönüşümü doğrulaması.'
      ],
      en: [
        'Binary 4,208,032-byte 1,000-slot .REC layout parsing and isolation of stale slots beyond validFrameCount.',
        'Preservation of raw uint8 ADC codes, V/div scales, offsets, and uint64 timestamps for both channels.',
        '≤ 1e-9 V physical voltage cross-check verified across all 3,200 points between paired sample .REC and .CSV captures.'
      ]
    },
    knownLimitations: {
      tr: [
        'REC formatı eldeki örneklerden çözümlenmiştir; tüm firmware, prob veya ayar kombinasyonları için resmi üretici spesifikasyonu değildir.',
        '504 baytlık blok başlığındaki tüm alanlar ve ardışık örneklerin min/max çifti olup olmadığı henüz kesinleşmemiştir.',
        'Kareler arası ~397 ms sayaç farkına karşın 0,5 s nominal pencere süresinin kesin kesintisiz edinim anlamı saha üreteciyle doğrulanmamıştır.'
      ],
      en: [
        'The REC layout was reverse-analyzed from provided samples and is not an official manufacturer specification across all firmware versions.',
        'Not all bytes in the 504-byte block header are decoded, and whether adjacent samples represent min/max envelope pairs remains unconfirmed.',
        'Nominal 0.5 s frame window vs ~397 ms inter-frame timestamp step is not yet verified as continuous gap-free acquisition.'
      ]
    },
    reference: 'UNI-T UTD2152S-E User Manual, REV.2, Section 12.3 & 13.2'
  },
  {
    id: 'hantek_dso4072c',
    brand: 'Hantek',
    model: 'DSO4072C',
    productFamily: {
      tr: 'MLI / MPS Test Düzeneği',
      en: 'MLI / MPS Test Fixture'
    },
    supportStatus: {
      code: 'pending_samples',
      tr: 'Doğrulanmadı — Orijinal kayıt dosyası bekleniyor (Uyumluluk henüz test edilmedi)',
      en: 'Pending Sample Files — Format and analyzer compatibility NOT yet verified'
    },
    supportedFormats: {
      tr: ['Format doğrulanması bekleniyor (CSV / Waveform dışa aktarma)'],
      en: ['Pending format verification (CSV / Waveform export)']
    },
    preferredMethodTitle: {
      tr: 'Beklenen saha test prosedürü (ön saha ölçüm talimatına dayalı)',
      en: 'Preliminary field capture procedure (based on initial field measurement guide)'
    },
    preferredSteps: {
      tr: [
        'Osiloskopa USB flash bellek takın.',
        'Normal MLI veya MPS test düzeneğini kullanın.',
        'A kanalını osiloskobun waveform veya CSV dışa aktarma işleviyle kaydedin.',
        'Aynı test yöntemini B kanalı için tekrarlayın.',
        'Her iki testte de sensörü normal inceleme yöntemine uygun şekilde ileri-geri hareket ettirin.',
        'A ve B kanal dosyalarını ayrı ayrı USB belleğe kaydedin.',
        'Cihazın otomatik oluşturduğu diğer yardımcı dosyaları da koruyun.'
      ],
      en: [
        'Insert a USB flash drive into the oscilloscope.',
        'Use the normal MLI or MPS test fixture.',
        'Capture Channel A using the scope waveform or CSV export function.',
        'Repeat the same test procedure for Channel B.',
        'In both captures, move the sensor smoothly back and forth matching your normal inspection method.',
        'Save Channel A and Channel B files separately to the USB drive.',
        'Keep any auxiliary files automatically generated by the instrument.'
      ]
    },
    preferredNotes: {
      tr: [
        'Hantek DSO4000 serisi kılavuzunda SAVE/RECALL menüsünde CSV kaydetme ve kaynak olarak CH1/CH2 seçme özelliği yer alır; UTILITY menüsünde ise waveform kaydetme seçenekleri açıklanır.',
        'Cihaz üzerindeki gerçek menü isimleri ve oluşturulan dosya formatları saha üzerinden doğrulanmalıdır.',
        'KRİTİK NOT: A ve B kanallarının ayrı testlerde kaydedilmesi eşzamanlı iki kanal kaydı anlamına gelmez. Bu tür dosyalarda doğrulanmamış kanal korelasyonu veya zaman eşleştirmesi yapılmaz.'
      ],
      en: [
        'The Hantek DSO4000 Series manual describes CSV saving with CH1/CH2 source selection under SAVE/RECALL and waveform saving options under UTILITY.',
        'Exact on-device menu labels and exported file structures must be verified on site.',
        'CRITICAL NOTE: Capturing Channels A and B in separate test runs is NOT a simultaneous two-channel recording. Unverified cross-channel correlation or time alignment will NOT be assumed.'
      ]
    },
    auxiliaryMethodTitle: {
      tr: 'Geliştirme ve Parser Yol Haritası',
      en: 'Development & Parser Roadmap'
    },
    auxiliarySteps: {
      tr: [
        'Örnek dosyalar geliştirme ekibine ulaştığında dosya başlığı ve birim ölçekleri incelenecektir.',
        'Doğrulanan format için ayrı Hantek parser modülü ve regresyon testleri eklenecektir.'
      ],
      en: [
        'Once field samples arrive, file headers and unit scaling will be analyzed.',
        'A dedicated Hantek parser module and fixture regression suite will then be added.'
      ]
    },
    auxiliaryNotes: {
      tr: ['Örnek kayıtlar ulaşmadan Hantek desteği uygulamada doğrulanmış olarak gösterilmez.'],
      en: ['Until verified sample captures are analyzed, Hantek support is explicitly marked as unverified.']
    },
    filesToSend: {
      tr: [
        'A kanalı orijinal waveform dosyası.',
        'B kanalı orijinal waveform dosyası.',
        'Cihaz tarafından otomatik oluşturulan ek dosyalar.',
        'Gerektiğinde osiloskop ayarlarının ekran görüntüsü.'
      ],
      en: [
        'Original Channel A waveform file.',
        'Original Channel B waveform file.',
        'Any auxiliary files automatically created by the scope.',
        'Screenshot/photo of oscilloscope settings when needed.'
      ]
    },
    preservationRule: {
      tr: 'Örnek dosyalar üzerinde manuel düzenleme veya Excel ile yeniden kaydetme yapılmadan ham haliyle paylaşılmalıdır.',
      en: 'Share exported files in original unmodified form without opening and re-saving in Excel or other editors.'
    },
    verifiedCapabilities: {
      tr: ['Henüz doğrulanmış özellik yok (örnek kayıt bekleniyor).'],
      en: ['None verified yet (awaiting field sample recordings).']
    },
    knownLimitations: {
      tr: [
        'Orijinal kayıt dosyaları henüz alınmadığından parser ve analiz uyumluluğu doğrulanmamıştır.',
        'Tek tek ayrı koşularda alınan A ve B kayıtları eşzamanlı kanal senkronizasyonu sağlamaz.'
      ],
      en: [
        'Parser and analyzer compatibility are unverified until original field recordings are supplied.',
        'Separate single-channel captures do not establish simultaneous A/B time synchronization.'
      ]
    },
    reference: 'Hantek DSO4000 Series User Manual, Save/Recall and Utility Sections'
  }
];
