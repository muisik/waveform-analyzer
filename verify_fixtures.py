"""Check observations from the supplied UNI-T sample files; not a universal parser."""
import hashlib
import math
import statistics
import struct
from pathlib import Path

root = Path(__file__).resolve().parent / 'fixtures'
expected = {
    'SAMPLE_CLEAN.rec': '428a130d49967346262540f0f393538988ab72d1acff12e9458e8201a6b8c80a',
    'SAMPLE_NOISY.rec': 'bd53ba7eda854431327c4ed41b6c20919c8529d2ffa5aac47147f46d02210916',
    'SAMPLE_FRAME1.csv': '6a0f8bfc6ce2a190082a9f678ec2fd3cae64f39ef2ab115dc5743332a46ea76e',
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

a = decode(raw['SAMPLE_CLEAN.rec'], 75)
b = decode(raw['SAMPLE_NOISY.rec'], 36)
for c in range(2):
    for i in range(36, 75):
        assert block(raw['SAMPLE_CLEAN.rec'], c, i) == block(raw['SAMPLE_NOISY.rec'], c, i)
rows = [[float(x.strip()) / 1000 for x in line.split(',')]
        for line in raw['SAMPLE_FRAME1.csv'].decode('utf-8-sig').splitlines()[6:] if line.strip()]
assert len(rows) == 1600 and all(len(r) == 2 for r in rows)
for i, row in enumerate(rows):
    for c, v in enumerate(row):
        assert math.isclose(v, b[0][c]['values'][i], rel_tol=0, abs_tol=1e-9)
assert (a[60][0]['scale'], a[61][0]['scale']) == (2, 1)
for frame, median in [(a[60][0], 4.64), (a[61][0], 5.30)]:
    assert math.isclose(statistics.median(frame['values']), median, abs_tol=1e-9)
for name, frames in [('SAMPLE_CLEAN', a), ('SAMPLE_NOISY', b)]:
    print(name, len(frames), 'frames;', len(frames) * 1600, 'values/channel')
    print('  nominal span:', sum(f[0]['span'] for f in frames))
    print('  inferred timestamp span:', (frames[-1][0]['timestamp'] - frames[0][0]['timestamp']) / 1e9)
    for c in range(2):
        values = [v for f in frames for v in f[c]['values']]
        print('  CH%d voltage range (inferred):' % (c + 1), min(values), max(values))
print('PASS: hashes, format fixtures, stale slots, all 3200 CSV comparisons and scale transition.')
print('Caution: these tests do not validate timebase semantics or voltage conversion across all configurations.')
