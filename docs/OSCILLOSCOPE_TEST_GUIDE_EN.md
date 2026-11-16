# UNI-T UTD2152S-E Oscilloscope Measurement & Capture Guide (EN)

> **STATUS / DISCLAIMER:** This document defines an **initial test profile** only — it is **NOT** a validated production quality standard or acceptance criterion. Final tolerances and capture parameters will be established after manufacturer protocol verification and field baseline validation.

---

## 1. Wiring, Common-Ground Safety & Channel Roles

- **Common Ground Warning:** Both CH1 and CH2 probe ground clips on the UNI-T UTD2152S-E share a common chassis ground (non-isolated inputs). Always connect ground leads to the same safe reference point on the test fixture to prevent short circuits or ground loops.
- **Channel Role Verification:**
  - **Wiper Output Channel:** Measures the potentiometer wiper voltage varying across mechanical stroke displacement.
  - **Noise Channel:** Measures the auxiliary noise signal (typically narrow-band / flat baseline) also monitored by service engineers via a speaker.
  - **Circuit & Speaker Documentation:** Record the exact Noise sense circuit schematic, coupling components, and speaker connection details (including whether the speaker load alters the sensed node).

---

## 2. Initial Oscilloscope Settings (`UNI-T UTD2152S-E`)

| Setting | Wiper Output Channel | Noise Channel | Rationale |
|---|---|---|---|
| **Coupling** | **DC** | **DC** with suitable DC offset *(separate **AC coupling** test if needed)* | DC coupling preserves baseline level shifts and dropouts. Run AC coupling only as a separate comparative capture. |
| **Vertical Scale (V/div)** | **2 V/div** (for 0–10 V stroke) | **~200 mV/div** starting scale | Refine Noise V/div finer (`100 mV/div`, `50 mV/div`) when no clipping occurs to improve mV/LSB resolution. |
| **Timebase** | **50 ms/div** | **50 ms/div** | Yields nominal `0.5 s` per captured frame. |
| **Acquisition Mode** | **Normal Sampling** *(plus separate **Peak Detect** validation capture)* | **Normal Sampling** *(plus separate **Peak Detect** validation capture)* | Record Normal and Peak Detect separately so pair-envelope differences can be compared cleanly. |
| **Average & Smoothing** | **OFF** | **OFF** | Averaging/smoothing hides short spikes and intermittent contact dropouts. |
| **Bandwidth & Probe Factor** | Recorded & consistent (`20 MHz` or `Full`, `1×` / `10×`) | Recorded & consistent (`20 MHz` or `Full`, `1×` / `10×`) | Match scope probe menu setting with the physical probe switch. |

> **Important Rule:** Do **not** alter vertical V/div, DC offset, timebase, or swap the device under test while a recording is active. Start a new capture file if settings change.

---

## 3. Recommended Test Sequence

1. **System Self-Noise Floor Check:** Capture a control recording (fixture powered without wiper movement, or fixed reference resistor / shorted probe check) to quantify the instrumentation and speaker-circuit noise floor independently.
2. **Static Holds:** Capture short stationary holds at **start**, **middle**, and **end** stroke positions.
3. **Full Forward–Reverse Strokes:** Perform several steady, smooth full-stroke forward and backward passes. This helps evaluate repeatable noise clusters relative to wiper voltage regions.

---

## 4. Capture Archival Checklist

- [ ] Save the original binary `.REC` file (primary input preserving all frames and hardware header bytes).
- [ ] Whenever possible, also save a companion `.CSV` export from the scope to verify voltage conversion against the binary recording.
- [ ] Capture a screenshot or photo showing oscilloscope settings (`V/div`, `Timebase`, `Coupling`, `Probe`, `Acquire mode`).
- [ ] Log product family, active stroke length (`mm`), resistance (`kΩ`), supply voltage (`V`), and Noise/speaker fixture details alongside the files.
