# Synthetic Sample Recordings (`samples/`)

Ready-to-open synthetic UNI-T `.REC` oscilloscope recordings spanning all 4 analog stroke brackets (`0–300 mm`, `301–500 mm`, `501–1250 mm`, `1251 mm+`) plus 2 Square Wave / Pulse Encoder A/B quadrature recordings.

> **Note:** These files are stored in the GitHub repository strictly for interactive testing and demonstration. They are **never embedded** into standalone HTML or `--no-fixtures` production EXE builds.
> All files are 100% synthetically generated via `node scripts/generate-demo-samples.mjs` (synthetic test waveforms, no external field captures).

| # | File | Stroke / Type | Bracket | Frames | Findings | Scenario (EN / TR) |
|---|---|---|---|---|---|---|
| 1 | `01_100mm_Clean_Reference.rec` | 100 mm | 0 – 300 mm | 30 | 0 | Healthy 100 mm baseline reference (0 findings; save as Layer B reference).<br>*Sağlam 100 mm referans kaydı (0 bulgu; Katman B referansı olarak kaydedilebilir).* |
| 2 | `02_100mm_Repeated_Contact_Noise.rec` | 100 mm | 0 – 300 mm | 30 | 6 | 100 mm capture with repeated CH1 noise bursts at ~42% stroke (~42 mm) across forward & reverse passes.<br>*İleri/geri geçişlerde ~%42 strok (~42 mm) civarında tekrarlayan CH1 temas gürültüsü.* |
| 3 | `03_250mm_Single_Sharp_Spike.rec` | 250 mm | 0 – 300 mm | 28 | 1 | 250 mm quiet capture with one isolated ~640 mV transient spike on Frame 18 (~75% stroke).<br>*250 mm sakin kayıtta Kare 18 üzerinde (~%75 strok) tekil ~640 mV ani sıçrama.* |
| 4 | `04_400mm_Clean_Reference.rec` | 400 mm | 301 – 500 mm | 32 | 0 | Healthy 400 mm baseline reference (0 findings; pair with samples 05 & 06).<br>*Sağlam 400 mm referans kaydı (0 bulgu; 05 ve 06 numaralı örneklerle karşılaştırılabilir).* |
| 5 | `05_400mm_Elevated_Noise_vs_Ref.rec` | 400 mm | 301 – 500 mm | 30 | 3 | 400 mm capture with widened baseline thickness & bursts (~25% & ~80%) triggering purple Layer B deviations vs Sample 04.<br>*Örnek 04 referansına karşı mor Katman B sapmaları üreten genişlemiş gürültü ve ~%25 / ~%80 kümeleri.* |
| 6 | `06_400mm_Wiper_Dropout_Step.rec` | 400 mm | 301 – 500 mm | 28 | 2 | 400 mm capture with quiet CH1 and a sharp ~1.2 V contact dropout step on CH2 Position Output (~55% stroke).<br>*CH1 sakin iken CH2 Konum Çıkışında (~%55 strok) ~1,2 V ani kontak kopması / seviye basamağı.* |
| 7 | `07_750mm_Clean_Reference.rec` | 750 mm | 501 – 1250 mm | 32 | 0 | Healthy 750 mm long-stroke reference (0 findings; 0-10 V full sweeps).<br>*Sağlam 750 mm uzun strok referans kaydı (0 bulgu; tam 0-10 V süpürmeler).* |
| 8 | `08_750mm_MultiZone_Wear_And_Shift.rec` | 750 mm | 501 – 1250 mm | 36 | 4 | 750 mm multi-defect capture: ~20% & ~65% wear bursts, CH1 DC level shift, and prolonged instability (great for Auto-Fill PDF report).<br>*750 mm çoklu bulgu kaydı: ~%20 ve ~%65 aşınma kümeleri, CH1 DC seviye kayması ve uzamış kararsızlık (Otomatik PDF Rapor testi için ideal).* |
| 9 | `09_1500mm_Clean_ScaleSwitch.rec` | 1500 mm | 1251 mm ve Üstü | 30 | 0 | 1500 mm healthy capture with a deliberate CH1 1 -> 2 V/div scale change at Frame 20->21 (isolated boundary flag, zero false spikes).<br>*1500 mm sağlam kayıtta Kare 20->21 arası CH1 1 -> 2 V/div ölçek değişimi (sınır bayrağı ayrıştırılır, sahte darbe üretmez).* |
| 10 | `10_1500mm_Severe_Burst_And_Saturation.rec` | 1500 mm | 1251 mm ve Üstü | 32 | 5 | 1500 mm severe fault capture with 720 mV bursts, ADC upper-rail clipping on Frame 26, and 10 stale trailing bank slots safely ignored.<br>*1500 mm ağır bozulma kaydı: 720 mV darbeler, Kare 26 ADC üst sınır kırpılması ve yoksayılan 10 bayat arka slot.* |
| 11 | `11_PulseEncoder_5V_Clean_AB_Quadrature.rec` | Pulse A/B | Enkoder / Kare Dalga | 24 | 0 | Clean 0–5 V TTL quadrature A/B square-wave encoder (90° phase lead, 50% duty, 0 false edge spikes).<br>*Temiz 0–5 V TTL kuadratür A/B kare dalga enkoder (90° faz farkı, %50 duty, 0 sahte kenar darbesi).* |
| 12 | `12_PulseEncoder_24V_MissingPulse_Glitch_Phase.rec` | Pulse A/B | Enkoder / Kare Dalga | 24 | 6 | 0–24 V HTL A/B encoder with injected missing pulse (F4), glitch (F8), duty drift (F12), plateau overshoot (F15), A/B phase slip (F18), and stuck CH2 frame (F21).<br>*0–24 V HTL A/B enkoderde kayıp darbe (K4), parazit darbesi (K8), duty kayması (K12), plato taşması (K15), A/B faz kayması (K18) ve takılı CH2 karesi (K21).* |

## Suggested Quick Trial Workflow

1. Open `04_400mm_Clean_Reference.rec`, enter `Strok: 400` on the subbar, open **Settings → 2. Healthy Reference Profiles**, and click **Save Active Recording**.
2. Activate that saved reference, then open `05_400mm_Elevated_Noise_vs_Ref.rec` to see purple **Layer B reference deviations** alongside red findings.
3. Open `08_750mm_MultiZone_Wear_And_Shift.rec`, set `Strok: 750`, click **Export → Build Report...** (`📑 Rapor Hazırla`) to test **Auto-Fill Findings** and **selectable vector A4 PDF** generation.
4. Open `11_PulseEncoder_5V_Clean_AB_Quadrature.rec` (0 false spikes, 90° quadrature verified) and `12_PulseEncoder_24V_MissingPulse_Glitch_Phase.rec` to test the **Square Wave / Pulse Encoder** profile.
