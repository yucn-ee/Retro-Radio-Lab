"""SciPy reference for the RF band-pass of `src/receiver/rfFilter.ts` (spec receiver-mvp-dsp, task 10.1).

Writes `tests/reference/bandpass.json`. The Vitest test `tests/unit/bandpassReference.test.ts`
compares `sosResponse(bpfSosForSetting(...))` against it within 0.1 dB.

Usage (from the repository root):
    py -m pip install numpy scipy      # once
    py scripts/reference/bandpass_reference.py
    npm.cmd test

Definition matched (see `designButterworthBandpass` in `src/dsp/sos.ts`):
  * "sections" = N = analog Butterworth prototype order. The band-pass has order 2N and is N
    biquads. `scipy.signal.butter(N, [f1, f2], btype="band", output="sos", fs=FS)` also returns
    order 2N as N sections, so the section count matches without remapping.
  * Both use the analog low-pass to band-pass transform with prewarped edges
    W = 2 fs tan(pi f / fs), W0 = sqrt(W1 W2), B = W2 - W1, then the bilinear transform. SciPy's
    `butter` with `fs` does exactly this. Zeros land at z = +1 and z = -1 (N each) in both.
  * Gain: SciPy normalises the analog prototype to 0 dB at W0, and the bilinear transform maps
    that to the digital frequency fc = (fs/pi) atan(W0 / (2 fs)). TS normalises to exactly 0 dB at
    the same fc. The two definitions therefore agree; only section ordering and per-section gain
    split differ, and neither changes the cascade magnitude response.
  * -3 dB edges are centre -/+ effectiveBandwidth / 2 (a linear edge pair, as `bpfEdgesHz`), with
    the effective bandwidth clamped as `effectiveBandwidthHz` in `rfFilter.ts`.

No shebang on purpose: the Windows `py` launcher honours a `#!/usr/bin/env python3` line and
would pick whatever `python3` is first on PATH (here an MSYS2 build without NumPy).

Deterministic: no randomness, fixed centres and fixed frequency grid, stable JSON key order.
"""
import json
import os

import numpy as np
from scipy import signal

FS = 48000
NYQUIST_HZ = FS / 2
EDGE_MARGIN_HZ = 500
# Setting -> (nominal bandwidth Hz, sections N). Mirrors RF_FILTER_TABLE in rfFilter.ts.
SETTINGS = {"wide": (14000, 3), "medium": (5000, 4), "narrow": (3000, 4)}
# Station centres 8000 / 16000, window ends 6000 (dial 1075) and 18000 (dial 1095; both clamp WIDE),
# plus interior and mid-band centres.
CENTRES_HZ = [6000, 7000, 8000, 9600, 12000, 14400, 16000, 17000, 18000]
# 100 Hz grid, 100..23900 Hz (avoids the exact DC / Nyquist zeros).
GRID_HZ = list(range(100, 24000, 100))
# The test only compares points where the reference is above this level (deep stopband values are
# numerically noisy and not meaningful for a 0.1 dB check).
FLOOR_DB = -100.0


def effective_bandwidth_hz(centre_hz, nominal_hz):
    return min(
        nominal_hz,
        2 * (centre_hz - EDGE_MARGIN_HZ),
        2 * (NYQUIST_HZ - EDGE_MARGIN_HZ - centre_hz),
    )


def main():
    cases = []
    freqs = np.array(GRID_HZ, dtype=float)
    for setting, (nominal, sections) in SETTINGS.items():
        for centre in CENTRES_HZ:
            bw = effective_bandwidth_hz(centre, nominal)
            f1, f2 = centre - bw / 2, centre + bw / 2
            sos = signal.butter(sections, [f1, f2], btype="band", output="sos", fs=FS)
            assert sos.shape[0] == sections, (sos.shape, sections)
            _, h = signal.sosfreqz(sos, worN=freqs, fs=FS)
            mag_db = 20 * np.log10(np.maximum(np.abs(h), 1e-300))
            cases.append(
                {
                    "setting": setting,
                    "centreHz": centre,
                    "effectiveBandwidthHz": bw,
                    "sections": sections,
                    "f1Hz": f1,
                    "f2Hz": f2,
                    "magDb": [float(v) for v in mag_db],
                }
            )
    out = {
        "generator": "scripts/reference/bandpass_reference.py",
        "fs": FS,
        "floorDb": FLOOR_DB,
        "freqsHz": GRID_HZ,
        "cases": cases,
    }
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
    path = os.path.join(root, "tests", "reference", "bandpass.json")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(out, fh, indent=1)
        fh.write("\n")
    import scipy

    print("wrote", path, "cases", len(cases), "numpy", np.__version__, "scipy", scipy.__version__)


if __name__ == "__main__":
    main()
