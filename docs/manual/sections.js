/**
 * Canonical Bilingual Manual Content (docs/manual/sections.js)
 *
 * Kept strictly separated from UI logic and bundled cleanly into HTML & single-file EXE at build time.
 * Every control, shortcut, and feature documented here corresponds directly to implemented behavior.
 */

export const MANUAL_SECTIONS = [
  {
    id: 'quickstart',
    title: { tr: '1. Hızlı Başlangıç', en: '1. Quick Start' },
    badge: { tr: '2–5 dk Akış', en: '2–5 min Flow' },
    blocks: {
      tr: [
        { type: 'callout', tone: 'info', text: 'Normal bir ürün incelemesi için hedeflenen değerlendirme süresi 2–5 dakikadır. Uygulama varsayılan adaptif ayarlarla ek parametre düzenlemesi olmadan çalışır. Üst çubuk sağındaki dil menüsü tüm arayüzü, grafikleri, raporları ve bu kılavuzu eşzamanlı olarak değiştirir.' },
        { type: 'heading', text: 'Temel İnceleme İş Akışı' },
        {
          type: 'steps',
          items: [
            'Osiloskop üzerinden orijinal waveform kaydını (tercihen .REC) alın.',
            'Üst çubuktaki "Dosya Aç" butonunu kullanın veya dosyayı doğrudan pencereye sürükleyip bırakın (.REC / desteklenen .CSV).',
            'Otomatik belirlenen kanal rollerini (Noise Kanalı vs Cetvel Çıkışı) üst özet şeridinde veya grafik legend\'ında kontrol edin.',
            'Biliniyorsa üst çubuktan veya Ayarlar modalından ürün ailesini, etkin stroku (L mm) ve nominal çıkış gerilim aralığını (Vspan) seçin.',
            'İnceleme sekmesinde üst grafikten orijinal fiziksel gerilimi (V), alt grafikten yerel dalgalanmayı (mV) inceleyin.',
            '"◀ Bulgu / Bulgu ▶" butonlarıyla veya yarı saydam bölge bantlarına / "🔎 Bulgular" sekmesine tıklayarak öncelikli inceleme bölgeleri arasında gezinin.',
            'Gerektiğinde fare tekerleği, orta tuşla gezinme (pan) veya sol tuşla kutu seçimi ile detaylara yaklaşın; A/B ölçüm imleçleriyle genlik (mV, LSB, Cetvel için %FS/mm) ve nominal süre farkını ölçün.',
            'Gerekli gördüğünüz bölgelere not ekleyin ("📌 İşaretle") ve teknik değerlendirmenizi tamamlayın.'
          ]
        }
      ],
      en: [
        { type: 'callout', tone: 'info', text: 'Target review duration per product is 2–5 minutes. Default adaptive settings work cleanly without manual tuning. Use the global topbar language menu to switch the entire interface, charts, reports, and manual language together.' },
        { type: 'heading', text: 'Core Inspection Workflow' },
        {
          type: 'steps',
          items: [
            'Capture the original waveform recording (preferably .REC) from the oscilloscope.',
            'Open the .REC or supported .CSV file via "Open File" ("Dosya Aç") or drag-and-drop directly onto the application window.',
            'Verify automatically detected channel roles (Noise Monitor vs Position Output) in the legend and summary strip.',
            'If known, select product family, effective stroke (mm), and output voltage span (Vspan) via the top selector or Settings modal.',
            'Examine physical voltage traces (V) in the upper plot and local signal variation (mV) in the lower plot.',
            'Step through prioritized investigation regions using "◀ Finding / Finding ▶", clicking translucent plot bands, or using the "🔎 Findings" tab.',
            'Navigate with middle-mouse drag (pan only) or zoom with mouse wheel / left-drag box selection; measure amplitude (mV, LSB, plus %FS/mm on Position Output) and nominal time deltas with A/B cursors.',
            'Add inspection annotations ("📌 Mark") where needed and finalize your technical assessment.'
          ]
        }
      ]
    }
  },
  {
    id: 'usage',
    title: { tr: '2. Program Kullanım Talimatları', en: '2. Program Usage Guide' },
    blocks: {
      tr: [
        { type: 'callout', tone: 'info', text: 'Bu bölümdeki tüm buton, sekme ve kısayollar mevcut v1.1.0 sürümünde doğrudan çalışan gerçek işlevlerle birebir eşleştirilmiştir. Üst çubuk sağındaki dil menüsü arayüzü, analiz metinlerini, raporları, dışa aktarmaları ve kılavuzu birlikte günceller (oturum tercihinde saklanır).' },
        {
          type: 'list',
          items: [
            { label: 'Dil Seçimi (TR / EN)', desc: 'Yalnızca ana üst çubuğun sağındaki dünya+bayrak menüsünden seçilir; arayüzü, grafik eksenlerini, kanal rollerini, bulgu listesini, PNG/PDF raporlarını ve bu kılavuzu veri ile zoom konumunu koruyarak anında günceller.' },
            { label: 'Dosya Açma', desc: '"Dosya Aç" butonu, pencere üzerine sürükle-bırak veya Windows masaüstünde .EXE simgesinin / komut satırının dosya argümanı (.rec / .csv, büyük/küçük harf duyarsız). Tam pakette üstteki "Örnek" listesinden gömülü örnekler açılabilir (--no-fixtures üretim paketinde gizlidir).' },
            { label: 'Marka / Tema ve Kanal Rolleri', desc: '"⚙ Ayarlar → 1. Marka ve Rapor Teması" bölümünden firma adı, şeffaf PNG/SVG logo (yükseklik kaydırıcısı + otomatik ince dış çizgi) ve WCAG koyu/açık kontrastlı üst başlık/rapor rengi ayarlanır. Üst grafik legend isimlerine veya özet şeritteki kanal kutucuklarına tek tıklama kanalı açar/kapatır; çift tıklama izole eder. "Ayarlar → 2. Kanal Rolleri" bölümünden Otomatik, Sabit / Gürültü Kanalı, Konum / Hareket Çıkışı, Kare Dalga / Enkoder veya Genel Sinyal seçilebilir.' },
            { label: 'Otomatik ve V/div Dikey Ölçek (10 div)', desc: 'Üst grafik tüm görünür kanalları tek ortak Y ekseninde, en geniş gerilim aralığını kapsayacak şekilde otomatik ölçekler; "↕ Oto Y" (veya F tuşu) görünür veriye otomatik dikey sığdırır. "V/div" seçildiğinde (5 mV/div – 10 V/div) 10 div üzerinden görünür sinyali otomatik ortalar (ölçüm verisini değiştirmez). "⟲ Tüm Kayıt" (R) tüm kayda döner.' },
            { label: 'Üst Çubuk, Ortalanmış Sekmeler, Strok / Tol ve Oto Seçimi', desc: 'Üst çubuğun ortasında 3 ana sekme ("📊 İnceleme", "🔎 Bulgular", "📋 Kayıt Bilgileri"), sağ tarafında ise "Dosya Aç", "Ayarlar", "?" (Yardım), dünya+bayrak dil menüsü ve Tam Ekran ikonu yer alır. İkinci satırdaki "Strok", "CH1 Tol (mV)" ve "CH2 Tol (mV)" kutularının yanında daima durum ikonu bulunur: boşken "↵", yazarken mavi "Set", aktifken yeşil "✓" (üzerine gelindiğinde kırmızı "✕" olup tek tıkla sıfırlar). Herhangi bir Tol girildiğinde "Oto:" seçicisi silik "Manuel" görünümüne geçer (açılan listede Manuel seçeneği yer almaz); listeden "Hassas / Dengeli / Yüksek Eşik" seçildiğinde girilmiş toleranslar otomatik temizlenir.' },
            { label: 'Birleşik Bulgular, Referans Sapmaları ve Manuel İşaretler', desc: '"📌 İşaretle" butonu tek noktayı, A–B aralığını veya görünür pencereyi altın sarı renkle işaretler. Otomatik bulgular (kırmızı/turuncu), Sağlam Referans Sapmaları (mor) ve Manuel İşaretler (sarı) artık "🔎 Bulgular" sekmesindeki tek birleşik tabloda renk/kaynak filtresi, satır içi not ve rapor kutusuyla yönetilir; "🧹 İşaretleri Temizle" ve "⬇ Not / Bulgu CSV İndir" de aynı paneldedir.' },
            { label: 'Mod (Analog / Enkoder), Alt Grafik ve 4\'lü Lejant Düğmesi', desc: 'Araç çubuğundaki "Mod: Analog / Enkoder" düğmesi dosya açıldığında otomatik geçiş yapar ve istenildiğinde elle değiştirilebilir. Analog modunda "Alt Grafik: Dalgalanma / Sıçrama" ikili geçiş yaparken, Enkoder modunda "Alt Grafik: Plato (mV)" tekli moda geçer ve varsayılan fare etkileşimi yatay zaman zumu + tam boy yatay şerit seçimine döner (Ctrl+Tekerlek, Oto Y, V/div ve Orta Tuş Pan serbest kalır). Grafik sağ üstündeki 4 lejant düğmesi ("Şüpheliler", "Referanslar", "İşaretler", "Kare Sınırları") işaret katmanlarını bağımsız açar/kapatır.' },
            { label: 'Fare Tekerleği ile Oransal / Yatay Zoom', desc: 'İmlecin bulunduğu noktayı sabit tutarak 1/1.2 (yaklaş) ve 1.2 (uzaklaş) oranında tam matematiksel ters zoom uygular. Analog modda düz tekerlek X+Y, Shift+Tekerlek yalnızca X, Ctrl+Tekerlek yalnızca Y ölçekler. Enkoder modunda düz tekerlek yalnızca yatay X (kare dalga raylarını bozmadan), Ctrl+Tekerlek yalnızca Y, Shift+Tekerlek X+Y ölçekler.' },
            { label: 'Orta Fare Tuşu ile Yalnızca Gezinme (Pan)', desc: 'Orta fare tuşunu basılı tutup sürükleyerek yalnızca X ve aktif panelin Y ekseninde doğrudan kaydırma yapın; kutu seçimi/zoom tetiklenmez, tarayıcı autoscroll ve metin seçimi devre dışıdır.' },
            { label: 'Sol Tuş Sürükleme (Kutu / Yatay Şerit) ve Çift Tıklama', desc: 'Sol fare tuşuyla sürükleme Analog modda dikdörtgen kutu zoom, Enkoder modunda tüm yüksekliği kapsayan yatay zaman şeridi seçimi yapar; grafik üzerinde çift tıklayarak tüm kayıt X ve Oto-Y ölçeğe dönün.' },
            { label: 'A/B Ölçüm İmleçleri', desc: '"İmleç A" / "İmleç B" butonlarıyla veya doğrudan grafikte Shift+Tık (A) ve Alt+Tık (ya da Ctrl+Tık) (B) ile grafik üzerinde herhangi bir noktaya tıklayarak en yakın örneği işaretleyin. ΔV (V ve mV), aktif LSB karşılığı, Δt (nominal ms), Cetvelde eşzamanlı Strok (% / mm) konumu ve Enkoder kanallarında A–B arasındaki gözlenen darbe sayısı gösterilir. "✕" imleçleri temizler.' },
            { label: 'Önceki / Sonraki İnceleme Bölgesi', desc: '"◀ Bulgu / Bulgu ▶" butonlarıyla grafikte açık olan tüm kırmızı bulgular, mor referans sapmaları ve sarı manuel işaretler arasında sırayla gezinin veya grafikteki işaretlere/bantlara doğrudan tıklayarak özet kartını açın.' },
            { label: 'Bulgular, Strok Haritası ve Konumsal Gruplar', desc: '"🔎 Bulgular" sekmesi en üstte Position Output geriliminden türetilen yatay strok inceleme haritasını gösterir; gri bölgeler ölçüm kapsamı dışındadır ve sağlıklı varsayılmaz. Kullanıcı Vmin–Vmax aralığı girmediyse geçici gözlenen aralık (~%0–100 göreli) açık uyarı ve kesikli kenarlıkla ayrılır, doğrulanmış tam strok % ile karıştırılmaz. İleri-geri geçişlerde benzer strok bölgesinde tekrarlayan olaylar konumsal grup olarak toplanır; sabit veya hareketi doğrulanamayan kayıtlarda geçiş sayısı "Belirlenemedi" olarak kalır.' },
            { label: 'Not Düzenleme ve Sınıflandırma', desc: 'Otomatik bulgu ve referans sapmalarında özet karttan ve Bulgular tablosundan yalnızca serbest inceleme notu yazılıp rapora eklenir; manuel sarı işaretlerde ise ek olarak sınıflandırma seçimi ("Çözüldü" dahil) ve silme işlemi kullanılabilir.' },
            { label: 'Tam Ekran', desc: '"⛶ Tam ekran" butonu mevcut zoom/kanal durumunu koruyarak grafiği tam pencereye/ekrana genişletir; ESC veya aynı buton ile çıkılır.' },
            { label: 'Görsel ve PDF Kanıt Dışa Aktarma', desc: 'İnceleme sekmesindeki "📤 Dışa Aktar" menüsünden Görünür Aralığı PNG, Seçili Bölgeyi PNG, Tüm Kaydı PNG veya Seçili Bölgeyi 1 sayfalık yüksek çözünürlüklü PDF olarak kaydedin. Çıktı tüm uygulama ekranının görüntüsü değil; beyaz arka planlı grafik + ürün/kanal/strok/ölçüm teknik kanıt sayfasıdır ve mevcut zoom durumunu bozmaz. Notlar CSV dışa aktarımı "🔎 Bulgular" sekmesinden yapılır.' },
            { label: 'Kayıt Bilgileri ve Ham Örnek Denetçisi (Sekme 3)', desc: 'Üstteki 5 özet kartıyla birlikte altta Ham Örnek ve ADC Denetçisini sunar. Her kare tek parça olarak tablonun sağ altındaki sayfalama (1, 2, 3 …) ile gezilir; "◀ Kare / Git / Kare ▶" ve A / B tuşları sekmeden çıkmadan çalışır. "Yalnızca yüksek sapmalı örnekler" açıkken seçili CH1/CH2 Tol (veya Oto) eşiğine göre bulgu içeren örnekler süzülür ve "◀ Kare / Kare ▶" tuşları temiz kareleri otomatik atlayarak doğrudan sapmalı kareler arasında gezinir.' },
            { label: 'Rapora Bulgu Ekleme, Bulgu Fotoğrafı Kırpma ve PDF Raporu', desc: 'Bulgular tablosundan ("+ Rapor"), konumsal grup kartından ("📋 Grubu Rapora Ekle"), özet karttan veya grafikte seçili manuel görünür aralıktan istediğiniz bulguları rapor kuyruğuna ekleyin. "📑 Rapor Hazırla" penceresinde her bulguya "📷 Fotoğraf Ekle" ile yerel görsel eklenebilir; dahili çevrimdışı kırpıcı 3 sabit oran tuşu (4:3, 16:9, 1:1), sürükle/yakınlaştır/90° döndür ve otomatik düşük kayıplı dengeli JPEG sıkıştırma ile fotoğrafı A4 PDF\'te tam genişlikteki bulgu grafiğinin hemen altına net ve okunaklı biçimde yerleştirir. Yazılım otomatik sağlam/arıza kararı vermez.' },
            { label: 'Ayarları Varsayılanlara Döndürme', desc: '"⚙ Ayarlar" penceresi altındaki "↺ Fabrika Varsayılanlarına Dön" butonu görünüm, adaptif tarama, ürün profili ve manuel kalibrasyon ayarlarını sıfırlar.' }
          ]
        },
        {
          type: 'table',
          headers: ['Kısayol / Eylem', 'Gerçek Davranış'],
          rows: [
            ['Tekerlek Yukarı / Aşağı', 'Analog: X + Y zoom (1/1.2 ↔ 1.2)  |  Enkoder: Yalnızca yatay X zoom'],
            ['Shift + Tekerlek', 'Analog: Yalnızca yatay X zoom  |  Enkoder: X + Y orantılı zoom'],
            ['Ctrl + Tekerlek', 'Her iki modda yalnızca imleç altındaki panelde dikey Y zoom'],
            ['Orta Tuş Basılı Sürükle', 'X ve aktif panel Y üzerinde kaydırma (Pan)'],
            ['Sol Tuş Sürükle', 'Analog: Kutu zoom  |  Enkoder: Tam boy yatay zaman şeridi seçimi (yalnızca X)'],
            ['Çift Tıklama', 'Tüm kayıt X + otomatik Y ölçek'],
            ['Shift+Tık / Alt+Tık (Üst Grafik)', 'A imleci / B imleci koyma'],
            ['← / →  |  Shift + ← / →', 'Önceki/Sonraki blok  |  Önceki/Sonraki kare'],
            ['↑ / ↓  |  F  |  R  |  ESC', 'Yatay yaklaş/uzaklaş | Oto Y | Tüm Kayıt | Modal/Tam ekrandan çık']
          ]
        }
      ],
      en: [
        { type: 'callout', tone: 'info', text: 'Every control, tab, mouse gesture, and shortcut below corresponds directly to active implemented behavior in v1.1.0. Switching the global topbar language menu updates the full UI, plots, findings, reports, and manual together while keeping your active viewport.' },
        {
          type: 'list',
          items: [
            { label: 'Application Language (TR / EN)', desc: 'Controlled solely from the topbar globe+flag menu; updates every tab, axis label, channel role, finding summary, PDF report, and manual text dynamically without resetting data or zoom.' },
            { label: 'Opening Files', desc: 'Use "Open File", drag-and-drop onto the window, or pass a .REC / .CSV path via CLI/EXE icon drop (case-insensitive extensions). Sample fixture dropdown is shown only in full demo builds and omitted in --no-fixtures production builds.' },
            { label: 'Brand Theme & Channel Roles', desc: 'Configure optional Company Name, transparent PNG/SVG logo (height slider + automatic subtle hairline contour), and WCAG-adaptive Dark/Light header/report colors under "Settings → 1. Brand & Report Theme". Single-click upper legend items or summary pills to toggle channels; double-click to isolate. Select Auto, DC / Noise Monitor, Position / Motion Output, Square Wave / Pulse Encoder, or Generic Signal under "Settings → 2. Channel Roles".' },
            { label: 'Auto & 10-div V/div Vertical Scale', desc: 'The upper plot always uses a single shared Y axis automatically scaled across all visible channels to fit the widest voltage range. "↕ Fit Y" (F key) auto-fits the shared Y scale to visible data. Selecting a V/div option (5 mV/div – 10 V/div) auto-centers on the visible signal across 10 vertical divisions (never modifies measurement data). "⟲ Full Span" (R) resets full span.' },
            { label: 'Topbar Center Tabs, Stroke / CH1-CH2 Tol & Auto/Manual Switch', desc: 'The 3 main tabs sit centered in the dark topbar between Sample selection and the right group ("Open File", "Settings", circular "?" Help, Globe+Flag language menu, and icon-only Fullscreen). "Stroke", "CH1 Tol (mV)", and "CH2 Tol (mV)" keep a permanent inline status icon: "↵" when empty, blue "Set" while editing, and green "✓" when committed (turns into red "✕" on hover to clear with one click). Setting any Tol shows a muted "Manual" indicator beside the "Auto:" label without adding a Manual option to the dropdown; picking Sensitive, Balanced, or Strict automatically clears entered Tol limits.' },
            { label: 'Unified Findings, Reference Deviations & Manual Marks', desc: '"📌 Mark" bookmarks a single cursor point, A–B span, or visible range in gold. Automatic findings (red/orange), healthy-reference deviations (purple), and manual marks (gold) live together inside one unified table under "🔎 Findings" with color/source filters, inline notes, report toggles, "🧹 Clear Manual Marks", and CSV export.' },
            { label: 'Signal Mode (Analog / Encoder), Lower Plot & 4 Legend Toggles', desc: 'The "Mode: Analog / Encoder" button auto-switches on load and can be toggled manually anytime. In Analog mode, "Lower Plot: Fluctuation / Outliers" flips between two views; in Encoder mode, "Lower Plot: Plateau (mV)" locks to plateau ripple and switches default plot navigation to horizontal X-wheel and full-height horizontal time-strip drag (Ctrl+Wheel, Fit Y, V/div, and Middle-Drag Pan stay unlocked). Top-right legend toggles ("Suspected", "References", "Marks", and "Frame Bounds") independently toggle all overlay layers.' },
            { label: 'Proportional / Horizontal Mouse Wheel Zoom', desc: 'Cursor-centered zoom using exact inverse factors (1/1.2 zoom-in, 1.2 zoom-out). In Analog mode: plain Wheel = X+Y, Shift+Wheel = X only, Ctrl+Wheel = Y only. In Encoder mode: plain Wheel = horizontal X only (preserving 5 V / 24 V rails), Ctrl+Wheel = Y only, Shift+Wheel = X+Y proportional.' },
            { label: 'Middle-Mouse Pan Only', desc: 'Hold and drag the middle mouse button to pan/navigate X and hovered-panel Y cleanly; box selection is NOT triggered, and browser autoscroll/text selection are disabled.' },
            { label: 'Left-Drag (Box / Time-Strip) & Double-Click', desc: 'Drag the left mouse button for rectangular box zoom in Analog mode, or full-height horizontal time-strip selection (X only) in Encoder mode; double-click canvas for automatic full X + Y fit.' },
            { label: 'A/B Measurement Cursors', desc: 'Click "Cursor A / Cursor B" or Shift+Click (A) / Alt+Click (B) anywhere on the plot (snaps cleanly to the nearest sample) to measure ΔV (V, mV), active LSB, nominal Δt (ms), synchronized Stroke position (% / mm) on Position Output, and observed pulse count between A and B on Pulse Encoder channels. "✕" clears.' },
            { label: 'Prev / Next Inspection Navigation', desc: '"◀ Finding / Finding ▶" steps chronologically through all visible findings, reference deviations, and manual marks, or click any marker/band directly to zoom in and open its inspection card.' },
            { label: 'Findings, Stroke Map & Spatial Groups (Tab 2)', desc: '"🔎 Findings" renders a horizontal Stroke Inspection Map at the top. Gray zones represent unmeasured stroke intervals and are NEVER assumed healthy. When user Vmin–Vmax is omitted, the map switches to "Provisional Observed-Span (~0–100%)" styling so temporary observed swings are never confused with full-stroke %. Spatial pass counts remain "Undetermined" when physical sweep motion or reversal cannot be confirmed.' },
            { label: 'Notes & Manual Mark Classification', desc: 'Automatic findings and reference deviations accept free-text notes and Report toggles directly on the summary card or unified Findings row without unnecessary classification dropdowns; gold manual marks expose full classification options (including "Resolved") and Delete.' },
            { label: 'Fullscreen', desc: '"⛶ Fullscreen" expands the workspace preserving X/Y zoom and channel visibility; press ESC or toggle button to exit.' },
            { label: 'Evidence PNG & 1-Page PDF Export', desc: 'Use "📤 Export" on the Review toolbar to save Visible Range PNG, Selected Finding PNG, Full Recording PNG, or Selected Finding 1-Page PDF on a crisp white technical sheet containing metadata, product parameters, stroke position, measurements, A/B cursors, and clean high-DPI plots—without capturing UI chrome or altering current zoom. Annotation CSV export is in the Findings tab.' },
            { label: 'Recording Info & Raw Sample Inspector (Tab 3)', desc: 'Displays the 5 recording summary cards and the Raw Sample & ADC Inspector. Each frame is browsed as a single unit with numbered pagination (1, 2, 3 …) at the bottom-right; Frame buttons and per-row A / B buttons stay inside Tab 3. When "High-deviation samples only" is checked, samples are filtered strictly by active CH1/CH2 Tol (or Auto) findings and "◀ Frame / Frame ▶" automatically skips clean frames.' },
            { label: 'Report Builder, Per-Finding Photo Cropper & Vector A4 PDF', desc: 'Queue temporal findings ("+ Report"), spatial pass clusters ("📋 Queue Group for Report"), or manual zoomed ranges. Inside "📑 Build Report", each finding supports "📷 Attach Photo" opening a streamlined offline cropper with 3 side-by-side aspect preset buttons (4:3, 16:9, 1:1), pan/zoom/90° rotate, and automatic low-loss balanced JPEG compression, stacking the framed photo cleanly beneath the full-width finding waveform plot in selectable A4 PDFs. Technician assessment defaults to "Not evaluated".' },
            { label: 'Factory Reset Settings', desc: 'Use "↺ Reset to Factory Defaults" inside the Settings modal footer to restore all default view, adaptive sensitivity, profile, and calibration settings.' }
          ]
        },
        {
          type: 'table',
          headers: ['Input / Shortcut', 'Implemented Behavior'],
          rows: [
            ['Wheel Up / Down', 'Analog: X + Y zoom (1/1.2 <-> 1.2)  |  Encoder: Horizontal X-only zoom'],
            ['Shift + Wheel', 'Analog: Horizontal X-only zoom  |  Encoder: Proportional X + Y zoom'],
            ['Ctrl + Wheel', 'Vertical Y-only zoom on hovered panel independently (both modes)'],
            ['Middle-Button Drag', 'Pan/navigate X and hovered-panel Y only (no box selection)'],
            ['Left-Button Drag', 'Analog: Box zoom  |  Encoder: Full-height horizontal time-strip selection (X only)'],
            ['Double-Click', 'Auto-scale full extent X and fit Y'],
            ['Shift+Click / Alt+Click (Upper)', 'Set Measurement Cursor A / B'],
            ['ArrowLeft/Right | Shift+Arrows', 'Prev/Next block | Prev/Next frame'],
            ['ArrowUp/Down | F | R | ESC', 'Zoom X in/out | Fit Y | Reset full span | Close modal/fullscreen']
          ]
        }
      ]
    }
  },
  {
    id: 'test_rig',
    title: { tr: '3. Standart Test Düzeneği ve Kanal Rolleri', en: '3. Standard Test Rig & Channel Roles' },
    blocks: {
      tr: [
        { type: 'callout', tone: 'warn', text: 'Mevcut çalışma varsayımımız laboratuvar veya servis test düzeneğinin geçerli ve karşılaştırılabilir ölçümler ürettiğidir. Ancak düzeneğin iç elektronik devresi ve transfer fonksiyonu uygulama tarafından doğrulanmamıştır. Bu kılavuz mevcut test makinesi bağlantılarını değiştirmeyi gerektirmez.' },
        { type: 'heading', text: 'Sabit / Gürültü (DC / Noise Monitor) Kanalı' },
        {
          type: 'list',
          items: [
            { label: 'Karakteristik', desc: 'Genellikle sabit bir DC çalışma noktası etrafında seyreden, test düzeneği veya yükselteç tarafından üretilen gürültü/stabilite sinyali.' },
            { label: 'Saha Kullanımı', desc: 'Teknik servis ve üretim personeli bu sinyaldeki düzensizlikleri osiloskopta izleyebilir veya hoparlörlü test düzeneklerinde dinleyebilir.' },
            { label: 'İncelenen Durumlar', desc: 'Sinyal kalınlığı, ani sıçramalar, seviye kayması, bölgesel kararsızlıklar ve tekrarlayan olay kümeleri.' },
            { label: 'Önemli Kısıt', desc: 'Ölçülen gerilim doğrudan sensörün mekanik konum hatası değildir ve milimetre cinsinden konum hatasına çevrilmez.' }
          ]
        },
        { type: 'heading', text: 'Konum / Hareket Çıkışı (Position / Motion Output) Kanalı' },
        {
          type: 'list',
          items: [
            { label: 'Karakteristik', desc: 'Sensörün veya lineer transdüserin mekanik hareketine bağlı olarak tam çıkış aralığında (ör. 0–10 V) değişen gerilim sinyali.' },
            { label: 'İncelenen Durumlar', desc: 'Hareket eğilimi, yön değişimi eğriliği, temas kopması/basamaklar, çıkış düzgünlüğü ve strok bilgisi girilmişse tahmini strok konumu.' }
          ]
        },
        { type: 'heading', text: 'Kare Dalga / Enkoder (Square Wave / Pulse Encoder) Kanalı' },
        {
          type: 'list',
          items: [
            { label: 'Karakteristik', desc: '5 V TTL, 24 V HTL vb. iki seviyeli dijital darbe dizisi veya iki kanallı A/B 90° kuadratür enkoder çıkışı.' },
            { label: 'İncelenen Durumlar', desc: 'Kayıp darbe / uzamış periyot, dar parazit darbesi (glitch), doluluk oranı (duty) kayması, geçiş kenarları hariç plato çınlaması/taşması, sabit seviyede takılma ve A/B 90° faz kayması.' },
            { label: 'Önemli Kısıt', desc: 'Enkoder voltajı mm konumuna çevrilmez; üst şeritteki darbe sayısı yalnızca yakalanan karelerin içindeki gözlenen darbe toplamıdır (A ve B kanalını kıyaslamak için idealdir, tam tur/PPR toplamı değildir).' }
          ]
        },
        { type: 'paragraph', text: 'Kanal numaraları (CH1/CH2) ve grafik renkleri (mavi/turuncu) sabit rol tanımı değildir. Uygulama veriden otomatik rol önerisi üretir; farklı sinyaller için Ayarlar → 2. Kanal Rolleri bölümünden veya üstteki Mod anahtarından geçiş yapılabilir.' }
      ],
      en: [
        { type: 'callout', tone: 'warn', text: 'Our working assumption is that the laboratory or service test rig produces valid, comparable measurements; its internal schematic and transfer function are not verified by software. Do NOT alter existing test machine connections based on this guide.' },
        { type: 'heading', text: 'DC / Noise Monitor Channel' },
        {
          type: 'list',
          items: [
            { label: 'Characteristics', desc: 'Generated by a test fixture or noise amplifier; normally stays around a steady DC operating level.' },
            { label: 'Field Practice', desc: 'Technical service and production personnel inspect irregularities on scope traces or audio monitor rigs.' },
            { label: 'What Is Analyzed', desc: 'Signal thickness, sudden spikes, DC level shifts, localized instability, and repeated noise bursts.' },
            { label: 'Critical Constraint', desc: 'Measured Noise voltage is NOT directly a position error and must NEVER be converted to millimeters.' }
          ]
        },
        { type: 'heading', text: 'Position / Motion Output Channel' },
        {
          type: 'list',
          items: [
            { label: 'Characteristics', desc: 'Analog wiper/transducer voltage varying with mechanical displacement across the output span (e.g., 0–10 V).' },
            { label: 'What Is Analyzed', desc: 'Motion trend smoothness, turnaround curvature vs contact steps/dropouts, and estimated stroke position when stroke length is provided.' }
          ]
        },
        { type: 'heading', text: 'Square Wave / Pulse Encoder Channel' },
        {
          type: 'list',
          items: [
            { label: 'Characteristics', desc: 'Two-level digital pulse train (5 V TTL, 24 V HTL, etc.) or dual-channel A/B 90° quadrature encoder output.' },
            { label: 'What Is Analyzed', desc: 'Missing pulses / extended periods, narrow glitches / bounce, duty-cycle drift, edge-excluded logic plateau ringing/overshoot, stuck/dead frames, and A/B 90° quadrature phase errors.' },
            { label: 'Critical Constraint', desc: 'Pulse voltage is NEVER converted to mm; observed pulse counts reflect edges inside recorded frames only (ideal for comparing CH1 A vs CH2 B, not absolute total PPR/revolutions).' }
          ]
        },
        { type: 'paragraph', text: 'Channel indices (CH1/CH2) and trace colors do NOT define channel roles. Roles are auto-suggested from signal behavior and can always be confirmed under Settings → 2. Channel Roles or via the top Mode toggle.' }
      ]
    }
  },
  {
    id: 'measurement_guidelines',
    title: { tr: '4. Genel Ölçüm Önerileri', en: '4. General Measurement Guidelines' },
    badge: { tr: 'Başlangıç Önerisi', en: 'Initial Profile' },
    blocks: {
      tr: [
        { type: 'callout', tone: 'warn', text: 'Bunlar genel saha test alışkanlıklarına dayanan başlangıç ölçüm önerileridir; doğrulanmış zorunlu üretim kalite limitleri değildir.' },
        { type: 'heading', text: 'Genel İnceleme ve Hassas İnceleme Ölçekleri' },
        {
          type: 'list',
          items: [
            { label: 'Genel İnceleme — Noise Kanalı', desc: '1 V/div yaygın kullanılan başlangıç dikey ölçeğidir.' },
            { label: 'Genel İnceleme — Position Output', desc: 'Tüm hareket aralığını kırpılmadan gösterecek şekilde ayarlanmalıdır; 0–10 V çıkışlarda 2 V/div uygun başlangıç seçeneğidir.' },
            { label: 'Hassas İnceleme — Noise Kanalı', desc: 'Cihazın desteklediği 100–300 mV/div civarındaki daha hassas ölçekler kullanılabilir (mevcut üretim testlerinde daha hassas ölçekler de kullanılabilmektedir).' },
            { label: 'DC Ofset Doğrulaması', desc: 'Hassas kademeye inildiğinde DC ofset uygun ayarlanmalı ve sinyalin üstten/alttan kırpılmadığı (ADC doyumuna girmediği) doğrulanmalıdır.' }
          ]
        },
        { type: 'heading', text: 'Kayıt Sırasında Dikkat Edilecek Noktalar' },
        {
          type: 'list',
          items: [
            { label: 'Mevcut Test Makinesi', desc: 'Mevcut test makinesini ve normal bağlantılarını değiştirmeden kullanın.' },
            { label: 'Hareket Profili', desc: 'Cetveli normal test yöntemine uygun ileri-geri hareket ettirin; mümkünse düzenli birkaç tam strok hareketi kaydedin ve gerekirse sabit konumda ayrı kayıt alın.' },
            { label: 'Ayar Sabitliği', desc: 'Kayıt devam ederken ürünü değiştirmeyin ve osiloskop ayarlarıyla (V/div, ofset, timebase) oynamayın.' },
            { label: 'Gürültüyü Gizleyen Ayarlar', desc: 'Kısa darbeleri ve gürültüyü gizleyebilecek averaging / smoothing özelliklerini kapalı tutun.' },
            { label: 'Metadata ve Dürüstlük', desc: 'Edinim modu (Normal vs Peak Detect), coupling, prob katsayısı, timebase ve bant genişliğini mümkün olduğunca not edin. Uygulama dosya başlığından okuyabildiği alanları otomatik kullanır; okunamayan bilgileri tahmin ederek kesin değer gibi sunmaz.' }
          ]
        }
      ],
      en: [
        { type: 'callout', tone: 'warn', text: 'These are initial capture recommendations derived from general service bench practices — NOT validated mandatory production quality limits.' },
        { type: 'heading', text: 'General vs Sensitive Scale Guidelines' },
        {
          type: 'list',
          items: [
            { label: 'General Review — Noise Channel', desc: '1 V/div is a common initial vertical scale.' },
            { label: 'General Review — Position Output', desc: 'Set scale so the full stroke range fits without clipping; 2 V/div is an appropriate start for 0–10 V outputs.' },
            { label: 'Sensitive Review — Noise Channel', desc: 'Finer instrument scales around 100–300 mV/div may be used (even finer scales can be used in production fixtures).' },
            { label: 'DC Offset Verification', desc: 'When using sensitive scales, adjust DC offset properly and verify no upper/lower rail clipping occurs.' }
          ]
        },
        { type: 'heading', text: 'During Recording' },
        {
          type: 'list',
          items: [
            { label: 'Standard Connections', desc: 'Use the existing test machine and standard connections unchanged.' },
            { label: 'Motion Sequence', desc: 'Move the slider back and forth smoothly per normal testing; capture several full strokes if possible and separate stationary holds when needed.' },
            { label: 'Lock Settings', desc: 'Do NOT change oscilloscope settings or swap the product mid-recording.' },
            { label: 'Avoid Averaging/Smoothing', desc: 'Watch out for averaging or smoothing modes that mask short spikes or broadband noise.' },
            { label: 'Metadata & Provenance', desc: 'Record acquire mode, coupling, probe factor, timebase, and bandwidth when available. The app uses verified file metadata automatically and does not guess unreadable parameters as fact.' }
          ]
        }
      ]
    }
  },
  {
    id: 'interpreting',
    title: { tr: '6. Analiz Sonuçlarının Yorumlanması', en: '6. Interpreting Analysis Results' },
    blocks: {
      tr: [
        { type: 'callout', tone: 'warn', text: 'İşaretlenen bölgeler otomatik arıza kararları değil, teknik personelin incelemesi için önceliklendirilmiş bulgulardır. Bulguların sayısı doğrudan ürün kalitesini veya fiziksel arıza sayısını ifade etmez.' },
        {
          type: 'list',
          items: [
            { label: 'Sinyal Kalınlığı', desc: 'Belirli bir yerel pencere içindeki gerilim dalgalanmasını (P5–P95 veya min–max) ifade eder.' },
            { label: 'Ani Sıçrama (Darbe)', desc: 'Sinyalin yerel taban davranışından kısa süreli belirgin ayrışmasıdır.' },
            { label: 'Bölgesel Kalınlaşma', desc: 'Sinyalin aynı kayıt ve ölçek rejimi içindeki kendi karakteristiğine kıyasla belirli bir bölgede artan yerel dalgalanmasıdır.' },
            { label: 'Sürekli Yüksek Dalgalanma', desc: 'Tekil yerel anomalilerden ayrı değerlendirilen, kayıt geneline yayılan stabilite durumudur (1–2 LSB adımı cihaz dikey ölçeği kaynaklı da olabilir).' },
            { label: 'Tekrarlayan Noise ve Konumsal Gruplama', desc: 'Farklı kare veya ileri-geri geçişlerde benzer Position Output konumunda (±5 yüzde puan başlangıç toleransı; düşük güvende adaptif genişletilir) tekrar eden olaylar ortak inceleme grubunda toplanır. Bu sezgisel bir gruplamadır; aynı bölgedeki olayların kesin aynı fiziksel arızadan kaynaklandığını iddia etmez.' },
            { label: 'Konum Tahmin Güvenilirliği', desc: 'Position Output kanalı olay merkezinde tek örneklik parazitten arındırılmış adaptif ±5..±21 örneklik komşuluk ve yerel trend/eğrilik kestirimiyle hesaplanır: "Uygun veriyle tahmin edildi", "Sinyal bozulması nedeniyle düşük güvenli tahmin" veya "Belirlenemedi". Nominal aralık dışına çıkan gerilimler %0 veya %100 sınırına kırpılmaz, "Aralık dışı" olarak belirtilir.' },
            { label: 'Ölçüm Çözünürlüğü Etkisi', desc: 'Kaba V/div seçimi (ör. 80 mV/kod) nedeniyle çözünürlük yetersizse küçük mV sapmaları güvenilir biçimde ayrıştırılamaz.' }
          ]
        }
      ],
      en: [
        { type: 'callout', tone: 'warn', text: 'Flagged regions are prioritized engineering review candidates — NOT automatic fault verdicts. The raw count of findings does NOT directly measure product quality or defect count.' },
        {
          type: 'list',
          items: [
            { label: 'Signal Thickness', desc: 'Represents local voltage fluctuation width (P5–P95 or peak-to-peak) inside a window.' },
            { label: 'Sudden Spike / Impulse', desc: 'Short, sharp excursion departing significantly from local baseline spread.' },
            { label: 'Localized Thickening', desc: 'Visible broadening above the channel\'s own adaptive baseline within the same calibration and motion regime.' },
            { label: 'Sustained High Ripple', desc: 'Recording-wide baseline elevation evaluated separately from localized anomalies (note that 1–2 LSB ripples can reflect oscilloscope quantization step limits).' },
            { label: 'Repeated Noise & Spatial Grouping', desc: 'Noise events recurring around similar Position Output locations across passes (initial ±5 percentage-point heuristic tolerance, widened modestly on low-confidence edges) are grouped together. This heuristic never claims with certainty that events share one physical defect.' },
            { label: 'Position Reliability & Out-of-Range', desc: 'Position Output voltage at events is robustly estimated inside single frames (±5..±21 samples, outlier-rejected median vs local linear/quadratic fit) and labeled clearly: "Estimated from reliable data", "Low-confidence estimate due to signal corruption", or "Undetermined". Out-of-range voltages are NEVER silently clamped to 0% or 100%.' },
            { label: 'Resolution Limitation', desc: 'Insufficient vertical scale resolution (e.g., 80 mV/step) limits reliable evaluation of small deviations.' }
          ]
        }
      ]
    }
  },
  {
    id: 'stroke_profiles',
    title: { tr: '7. Strok Uzunluğu ve Ürün Profilleri', en: '7. Stroke Length & Product Profiles' },
    blocks: {
      tr: [
        {
          type: 'list',
          items: [
            { label: 'Doğal Farklılıklar', desc: 'Kısa ve uzun stroklu cetveller farklı doğal sinyal karakteristikleri gösterebilir.' },
            { label: 'Kısa Strok Duyarlılığı', desc: 'İdeal lineer çıkış ilişkisinde aynı mekanik titreşim miktarı, daha kısa stroklu bir cetvelde daha büyük gerilim değişimine (mV) karşılık gelebilir.' }
          ]
        },
        { type: 'formula', text: 'PositionPercent = 100 × (V_estimated − Vmin) / (Vmax − Vmin)  |  PositionMm = Etkin Strok L × PositionPercent / 100' },
        { type: 'formula', text: 'Eşdeğer konum dalgalanması (mm) = Gerilim dalgalanması (V) × Etkin strok L (mm) / (Vmax − Vmin)' },
        {
          type: 'list',
          items: [
            { label: 'Otomatik Gözlenen Aralık ve İki Kategorili Referans Kütüphanesi', desc: 'Strok (mm) ikincil çubukta girildiğinde doğrudan mm, girilmediğinde gözlenen alt–üst gerilim aralığı üzerinden % konum hesaplanır; özel Vmin/Vmax girmek gerekmez (kısmi strok kayıtlarında geçici aralık olduğu belirtilir). "Ayarlar → 3. Sağlam Referans Profilleri" iki ayrı kategori sekmesine ayrılır: "Analog / Cetvel" sekmesi zorunlu Strok (mm) ile 4 strok akordiyonuna (0–300, 301–500, 501–1250, 1251 mm ve Üstü) ayrılırken, "Kare Dalga / Enkoder" sekmesi strok gerektirmeden ray gerilim sınıfı (5 V TTL / 24 V HTL), duty ve plato çınlama tabanını saklar. Her iki kategori yerel JSON deposunda kalıcı saklanır, toplu JSON/JSONL içe-dışa aktarım ve grup ortalaması destekler.' },
            { label: 'Yalnızca Cetvel Çıkışı', desc: 'Konum ve eşdeğer mm hesaplaması yalnızca Position Output (Cetvel Çıkışı) kanalına uygulanır; Noise Monitor kanalına kesinlikle uygulanmaz.' },
            { label: 'Kabul Sınırı Politikası', desc: 'Strok uzunluğuna göre doğrulanmış saha karakteristikleri toplanana kadar sabit formüllerle otomatik noise kabul limitleri üretilmez. Ürün profilleri doğrulanmış sağlam ve arızalı referans kayıtlarından kademeli olarak geliştirilecektir.' }
          ]
        }
      ],
      en: [
        {
          type: 'list',
          items: [
            { label: 'Characteristic Differences', desc: 'Short-stroke and long-stroke potentiometers may naturally exhibit different noise and ripple baselines.' },
            { label: 'Sensitivity Relation', desc: 'Under an ideal linear transfer, the same physical vibration displacement produces a larger voltage swing on a shorter stroke.' }
          ]
        },
        { type: 'formula', text: 'PositionPercent = 100 × (V_estimated − Vmin) / (Vmax − Vmin)  |  PositionMm = EffectiveStrokeMm × PositionPercent / 100' },
        { type: 'formula', text: 'Equivalent position variation (mm) = Voltage variation (V) × Effective stroke L (mm) / (Vmax − Vmin)' },
        {
          type: 'list',
          items: [
            { label: 'Auto Observed Span & Dual-Category Reference Library', desc: 'When Stroke (mm) is entered on the subbar, positions display directly in mm; otherwise observed min–max voltage computes % automatically without manual Vmin/Vmax fields. Inside "Settings → 3. Healthy Reference Profiles", references are separated into two clean tabs: "Analog / Position" uses mandatory Stroke (mm) across 4 collapsible stroke accordions (0–300, 301–500, 501–1250, 1251 mm & Above), while "Square Wave / Encoder" requires no stroke and tracks rail voltage class (5 V TTL / 24 V HTL), duty cycle, and plateau ripple baselines. Both persist to local JSON storage with batch JSON/JSONL import/export, group median averages, and per-row Rename / Export / Delete actions.' },
            { label: 'Position Output Only', desc: 'Apply stroke position and equivalent mm strictly to the Position Output channel — NEVER convert Noise Monitor voltage into position error.' },
            { label: 'No Unverified Fixed Limits', desc: 'Fixed pass/fail noise thresholds are not fabricated from stroke length without field evidence; product profiles are built extensibly from verified healthy and faulty reference captures.' }
          ]
        }
      ]
    }
  },
  {
    id: 'limitations',
    title: { tr: '8. Ne Yapıyoruz / Ne Yapamıyoruz? — Sınırlar', en: '8. What It Does & Cannot Do — Scope & Limits' },
    blocks: {
      tr: [
        { type: 'callout', tone: 'warn', text: 'Bu yazılım %100 çevrimdışı çalışan bir osiloskop kayıt inceleme ve teknik raporlama aracıdır. Teknik değerlendirme sırasında aşağıdaki kapsam ve fiziksel ölçüm sınırlarını mutlaka göz önünde bulundurun.' },
        { type: 'heading', text: 'Yapabildikleri (Kapsam İçi)' },
        {
          type: 'list',
          items: [
            { label: 'Ham Veri Koruyarak İnceleme', desc: 'UNI-T .REC (1.000 kareye / 3,2 milyon örneğe kadar) ve fiziksel birimli .CSV kayıtlarını kaynak dosyayı değiştirmeden, sahte ADC kodu veya yapay ara değer üretmeden açar ve inceler.' },
            { label: 'Analog Stabilite ve Referans Karşılaştırması', desc: 'Kare içi yerel dalgalanmayı (P5–P95 ve P-P), ani sıçramaları, kontak kopmalarını, noise kümelerini, seviye kaymalarını ve ADC doyumunu ayırır; yumuşak yön değişimlerini hata sanmaz; Konum / Hareket Çıkışı için tahmini strok konumu (% / mm) çıkarır ve kayıtlı sağlam referans profilleriyle kıyaslar.' },
            { label: 'Kare Dalga / Enkoder Analizi (Kare İçi)', desc: '5 V TTL / 24 V HTL kare dalgalarda kayıp darbe, dar parazit (glitch), doluluk oranı (duty) kayması, kenarlar hariç plato çınlaması/taşması, sabit seviyede takılma ve iki kanallı A/B 90° faz kaymasını kare sınırları içinde yakalar; CH1 ve CH2 gözlenen darbe sayılarını yan yana karşılaştırmayı sağlar.' },
            { label: 'İzlenebilir Kanıt ve Seçilebilir Vektörel PDF', desc: 'Yüksek çözünürlüklü PNG / 1 sayfalık kanıt PDF, ham/not CSV çıktısı ve metni kopyalanabilir A4 teknik inceleme raporu üretir (marka/logo ve Koyu/Açık üst tema özelleştirmesiyle).' }
          ]
        },
        { type: 'heading', text: 'Yapamadıkları ve Fiziksel Sınırlar (Kapsam Dışı)' },
        {
          type: 'list',
          items: [
            { label: '.REC Karelerini Kesintisiz Birleştiremez', desc: 'UNI-T .REC modu kesintisiz veri kaydedici değil, kare kare seri çekim (1.600 örnek/kare) yapan bir donanım kaydıdır. Hızlı zaman tabanında kareler arasında donanım ölü zamanı (dead time) vardır ve aradaki darbeler dosyada hiç yoktur; yavaş zaman tabanında (~50 ms/div) kareler kaba zaman damgasıyla üst üste biner ve kör birleştirme yapay sıçrama veya enkoder periyot kayması üretir. Gerçek kesintisiz zaman ekseni gerektiğinde tek parça derin hafıza .CSV (veya kesintisiz USB logic analyzer / streaming osiloskop) kullanılmalıdır.' },
            { label: 'Gözlenen Darbe Sayısı ≠ Gerçek Toplam PPR / Tur Sayısı', desc: 'Üst şeritteki darbe toplamı yalnızca yakalanan karelerin içindeki kenarları sayar (A ile B kanalını kıyaslamak için kullanılır). Katalog PPR / RPM doğrulaması, Z (Index) kanalı eşleştirmesi ve frekans uzayı FFT jitter spektrumu yapılmaz.' },
            { label: 'Otomatik Sağlam / Arızalı Kararı Vermez', desc: 'Adaptif analiz doğrulanmış ürün kabul kriterlerinin yerine geçmez; yazılım otomatik kalite/garanti kararı üretmez ve PDF raporlarında değerlendirme varsayılan olarak "Değerlendirme yapılmadı" başlar.' },
            { label: 'Mekanik Lineerite Ölçmez ve Noise/Enkoderi mm\'ye Çevirmez', desc: 'Eşdeğer mm dalgalanması yalnızca Konum / Hareket Çıkışı kanalında yaklaşık lineer gerilim ölçeklemesidir; mutlak mekanik lineerite değildir ve Sabit / Gürültü veya Enkoder kanallarına asla uygulanmaz.' },
            { label: 'Ölçülmeyen Strok Bölgelerini Sağlıklı Saymaz', desc: 'Strok haritası ve raporlar yalnızca ölçülen kapsamı gösterir; kayıt sırasında gidilmeyen bölgeler gri kalır ve sağlıklı varsayılmaz.' },
            { label: 'Nominal Zaman Ekseni, Frekans ve Hız Sınırı', desc: 'REC karelerinin nominal gösterim süresi (0,5 s/kare) kesintisiz fiziksel edinim süresi değildir; kareler arası kesin frekans (Hz) veya mekanik hız (mm/s) hesaplanamaz. Ham örnek çiftlerinin min/max zarfı olup olmadığı ve test düzeneğinin iç noise devresi transfer fonksiyonu yazılım tarafından doğrulanmamıştır.' },
            { label: 'Canlı USB Bağlantısı ve Hantek Desteği', desc: 'Osiloskoba doğrudan USB üzerinden bağlanmaz. UNI-T UTD2152S-E .REC ve standart .CSV doğrulanmıştır; Hantek (DSO4072C / DSO4000) örnek dosyaları henüz teslim alınmadığından doğrulanmamıştır.' }
          ]
        }
      ],
      en: [
        { type: 'callout', tone: 'warn', text: 'Waveform Analyzer is a 100% offline oscilloscope file inspection and technical reporting tool. Always consider these verified capabilities and physical/scope boundaries during engineering review.' },
        { type: 'heading', text: 'What It Does (In Scope)' },
        {
          type: 'list',
          items: [
            { label: 'Non-Destructive Multi-Frame & CSV Inspection', desc: 'Opens UNI-T .REC (up to 1,000 frames / 3.2M values) and physical-unit .CSV files completely offline without modifying source files, fabricating ADC codes, or interpolating across frame gaps.' },
            { label: 'Analog Stability & Reference Comparison', desc: 'Measures intra-frame local fluctuation (P5–P95 and P-P), isolates spikes, contact dropouts, noise bursts, DC shifts, and ADC saturation while ignoring smooth direction reversals, estimates approximate Position / Motion stroke regions (% / mm), and compares against saved healthy references.' },
            { label: 'Square Wave / Pulse Encoder Diagnostics (Intra-Frame)', desc: 'Detects missing pulses, narrow glitches, duty-cycle drift, edge-excluded plateau ringing/overshoot, stuck/dead frames, and dual-channel A/B 90° quadrature phase mismatches inside 5 V TTL / 24 V HTL frames, plus observed pulse counts for A vs B comparison.' },
            { label: 'Traceable Evidence & Selectable Vector PDF Reports', desc: 'Exports crisp PNG / 1-page evidence PDFs, raw/annotation CSVs, and copyable UTF-8 vector A4 inspection reports with configurable company brand/logo and adaptive Dark/Light themes.' }
          ]
        },
        { type: 'heading', text: 'What It Cannot Do & Physical Limits (Out of Scope)' },
        {
          type: 'list',
          items: [
            { label: 'Cannot Stitch .REC Frames into Gap-Free Continuous Time', desc: 'UNI-T .REC records segmented 1,600-sample frames rather than continuous streaming data. Fast timebases incur hardware dead time where unseen pulses are physically absent from the file; slow timebases (~50 ms/div) overlap with coarse timestamps where blind cropping or cross-correlation risks artificial spikes or shifted encoder periods. Use a single deep-memory .CSV capture (or a USB logic analyzer / streaming oscilloscope) when uninterrupted continuous time is required.' },
            { label: 'Observed Pulse Count ≠ Physical Total PPR / Revolutions', desc: 'Counted pulses reflect only edges inside captured frames (ideal for comparing CH1 A against CH2 B). Catalog PPR / RPM validation, Z-index channel correlation, and frequency-domain FFT jitter spectra are not implemented.' },
            { label: 'No Automated QA Pass/Fail Decisions', desc: 'Adaptive analysis never replaces validated acceptance specs; software never issues automated pass/fail verdicts and PDF reports default assessment to "Not evaluated".' },
            { label: 'Not a Mechanical Linearity Machine & No Noise/Encoder mm Conversion', desc: 'Equivalent mm fluctuation applies strictly to Position / Motion Output as approximate linear voltage scaling — never absolute mechanical linearity and never derived from DC / Noise Monitor or Pulse Encoder channels.' },
            { label: 'Unmeasured Stroke Regions Are Never Assumed Healthy', desc: 'Stroke maps and reports explicitly mark untraveled intervals in gray.' },
            { label: 'Nominal Time Axis, Frequency & Fixture Scope', desc: 'Nominal frame sequence (0.5 s/frame) is not verified continuous physical time; true velocity (mm/s) or cross-frame frequency (Hz) cannot be derived. Whether adjacent raw .REC pairs represent min/max envelopes and the internal schematic/gain of external noise test fixtures remain unverified by software.' },
            { label: 'No Live USB Acquisition & Hantek Pending', desc: 'Does not connect directly to oscilloscopes over USB. UNI-T UTD2152S-E .REC and standard .CSV are verified; Hantek (DSO4072C / DSO4000) format support remains unverified until real sample captures arrive.' }
          ]
        }
      ]
    }
  }
];
