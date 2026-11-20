"""Check synthetic UNI-T sample fixture integrity, stale-slot layout, scale switch, and 3,200-sample CSV parity."""
import hashlib
import math
import statistics
import struct
from pathlib import Path

root = Path(__file__).resolve().parent / 'fixtures'
expected = {
    'SAMPLE_CLEAN.rec': '3d43c6ed5ccececd41313c5cb7d1a8e68d6a23334876924363cdfaf39564e403',
    'SAMPLE_NOISY.rec': '80f10a7373625d8b0bdaaa63909ca7f12c0335fa1cf986b2d96e2a6b8f72bf26',
    'SAMPLE_FRAME1.csv': 'a51351aa045f5ba01292d893502fd84d6d27ee3efacae65246c462083beb8e03',
}
raw = {name: (root / name).read_bytes() for name in expected}
for name, digest in expected.items():
    assert hashlib.sha256(raw[name]).hexdigest() == digest, f'Unexpected fixture: {name}'


def block(data, channel, frame):
    pos = 32 + (channel * 1000 + frame) * 2104
    return data[pos:pos + 2104]


def decode(data, expected_count):
    assert len(data) == 4208032
    assert struct.unpack_from('<HH', data, 22) == (1000, expected_count)
    result = []
    for i in range(expected_count):
        row = []
        for c in range(2):
            b = block(data, c, i)
            assert struct.unpack_from('<I', b, 0)[0] == 1
            assert struct.unpack_from('<I', b, 108)[0] == 1600
            timestamp = struct.unpack_from('<Q', b, 8)[0]
            span = struct.unpack_from('<Q', b, 112)[0] / 1e9
            assert span == 0.5
            scale = struct.unpack_from('<H', b, 386)[0] / 1000
            offset = struct.unpack_from('<h', b, 398)[0]
            codes = b[504:2104]
            values = [(v - 128 + offset) * scale / 25 for v in codes]
            row.append(dict(timestamp=timestamp, span=span, scale=scale,
                            offset=offset, codes=codes, values=values))
        result.append(row)
    return result


a = decode(raw['SAMPLE_CLEAN.rec'], 36)
b = decode(raw['SAMPLE_NOISY.rec'], 24)
# Verify slots 24..35 beyond validFrameCount=24 carry stale frames copied from SAMPLE_CLEAN.rec
for c in range(2):
    for i in range(24, 36):
        assert block(raw['SAMPLE_CLEAN.rec'], c, i) == block(raw['SAMPLE_NOISY.rec'], c, i)

csv_lines = raw['SAMPLE_FRAME1.csv'].decode('utf-8-sig').splitlines()
rows = [[float(x.strip()) / 1000 for x in line.split(',')]
        for line in csv_lines[5:] if line.strip()]
assert len(rows) == 1600 and all(len(r) == 2 for r in rows)
for i, row in enumerate(rows):
    for c, v in enumerate(row):
        assert math.isclose(v, b[0][c]['values'][i], rel_tol=0, abs_tol=1e-9)

assert (a[29][0]['scale'], a[30][0]['scale']) == (1, 2)
for frame, expected_med in [(a[29][0], 4.56), (a[30][0], 5.20)]:
    assert math.isclose(statistics.median(frame['values']), expected_med, abs_tol=0.12)

for name, frames in [('SAMPLE_CLEAN', a), ('SAMPLE_NOISY', b)]:
    print(name, len(frames), 'frames;', len(frames) * 1600, 'values/channel')
    print('  nominal span:', sum(f[0]['span'] for f in frames))
    print('  inferred timestamp span:', (frames[-1][0]['timestamp'] - frames[0][0]['timestamp']) / 1e9)
    for c in range(2):
        values = [v for f in frames for v in f[c]['values']]
        print('  CH%d voltage range (inferred):' % (c + 1), round(min(values), 4), round(max(values), 4))
print('PASS: hashes, synthetic fixtures, stale slots, all 3200 CSV comparisons and scale transition.')
