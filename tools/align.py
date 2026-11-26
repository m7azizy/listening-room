"""Align each story's official transcript (sentence by sentence) with its MP3 using faster-whisper.

Usage:
  python tools/align.py              # align every story not yet aligned, then rebuild the app data
  python tools/align.py --only 3     # just the first 3 not-yet-aligned stories
  python tools/align.py --build      # only rebuild the app data (same as tools/build.py)
Options: --model small.en  --device auto|cuda|cpu
"""
import argparse, difflib, json, os, re, sys, tempfile, time, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
CACHE = DATA / "align"

ABBR = re.compile(r"(?:\b(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|Prof|Gen|Gov|Sen|Rep|No|vs|etc|Inc|Co|Corp|Lt|Col|Capt|Mt|Ft)\.|"
                  r"\b(?:[A-Z]\.){2,}|\b[a-z]\.[a-z]\.|\b[A-Z]\.)$")


def split_sentences(text):
    parts = re.split(r'(?<=[.!?])(["”’)]*)\s+(?=["“‘(]*[A-Z0-9])', text)
    # re.split with a group returns [chunk, quote, chunk, quote, ...]
    chunks = []
    for i in range(0, len(parts), 2):
        c = parts[i] + (parts[i + 1] if i + 1 < len(parts) else "")
        chunks.append(c)
    out = []
    for c in chunks:
        c = c.strip()
        if not c:
            continue
        if out and ABBR.search(out[-1]) and not re.search(r'[”"’]$', out[-1]):
            out[-1] += " " + c
        else:
            out.append(c)
    return out


def norm_tokens(text):
    t = text.lower().replace("’", "'").replace("‘", "'")
    t = re.sub(r"(\d),(\d)", r"\1\2", t)
    return re.findall(r"[a-z0-9']+", t)


def para_text(p):
    return p.get("t") or p.get("c") or p.get("h") or ""


def add_cuda_dlls():
    """Make pip-installed NVIDIA DLLs (nvidia-cublas-cu12, nvidia-cudnn-cu12) loadable on Windows."""
    try:
        import nvidia
    except ImportError:
        return
    for base in nvidia.__path__:
        for b in Path(base).glob("*/bin"):
            os.add_dll_directory(str(b))
            os.environ["PATH"] = str(b) + os.pathsep + os.environ.get("PATH", "")


def decode_audio(path, sr=16000):
    """Decode any audio file to 16 kHz mono float32 with PyAV (avoids faster-whisper's own decoder)."""
    import av
    import numpy as np
    out = []
    with av.open(path) as c:
        rs = av.AudioResampler(format="s16", layout="mono", rate=sr)
        for frame in c.decode(audio=0):
            for f in rs.resample(frame):
                out.append(f.to_ndarray().reshape(-1))
        for f in rs.resample(None):
            out.append(f.to_ndarray().reshape(-1))
    return np.concatenate(out).astype(np.float32) / 32768.0


def download(url, path):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (learning-player)"})
    with urllib.request.urlopen(req, timeout=120) as r, open(path, "wb") as f:
        while True:
            b = r.read(1 << 16)
            if not b:
                break
            f.write(b)


def align_episode(model, ep, tmpdir):
    mp3 = os.path.join(tmpdir, f"{ep['id']}.mp3")
    download(ep["mp3"], mp3)
    try:
        segs, info = model.transcribe(decode_audio(mp3), language="en", word_timestamps=True, beam_size=5,
                                      vad_filter=False, condition_on_previous_text=False)
        words = []
        for s in segs:
            for w in s.words or []:
                for tok in norm_tokens(w.word):
                    words.append((tok, w.start, w.end))
        duration = info.duration
    finally:
        try:
            os.remove(mp3)
        except OSError:
            pass

    # official sentences, flattened, each with its tokens
    sents = []  # (para_idx, text, tokens)
    for pi, p in enumerate(ep["paras"]):
        for s in split_sentences(para_text(p)):
            sents.append((pi, s, norm_tokens(s)))
    off, owner = [], []
    for si, (_, _, toks) in enumerate(sents):
        off += toks
        owner += [si] * len(toks)
    wt = [w[0] for w in words]
    sm = difflib.SequenceMatcher(None, off, wt, autojunk=False)
    hit = [None] * len(sents)  # [start, end]
    matched = 0
    for a, b, n in sm.get_matching_blocks():
        for k in range(n):
            si = owner[a + k]
            st, en = words[b + k][1], words[b + k][2]
            matched += 1
            if hit[si] is None:
                hit[si] = [st, en]
            else:
                hit[si][0] = min(hit[si][0], st)
                hit[si][1] = max(hit[si][1], en)
    # require a reasonable share of each sentence's tokens? keep it simple: any hit counts
    # interpolate missing sentences between known neighbours
    n = len(sents)
    known = [i for i in range(n) if hit[i]]
    if not known:
        raise RuntimeError("no alignment")
    for i in range(n):
        if hit[i]:
            continue
        prev = max([k for k in known if k < i], default=None)
        nxt = min([k for k in known if k > i], default=None)
        lo = hit[prev][1] if prev is not None else 0.0
        hi = hit[nxt][0] if nxt is not None else duration
        span_lo = prev if prev is not None else -1
        span_hi = nxt if nxt is not None else n
        frac0 = (i - span_lo - 1) / (span_hi - span_lo - 1)
        frac1 = (i - span_lo) / (span_hi - span_lo - 1)
        hit[i] = [lo + (hi - lo) * frac0, lo + (hi - lo) * frac1]
    # make monotonic & contiguous: each sentence runs until the next one starts
    for i in range(1, n):
        if hit[i][0] < hit[i - 1][0]:
            hit[i][0] = hit[i - 1][0]
    # keep the real end (plus a short tail), but never overlap the next sentence
    for i in range(n):
        own = max(hit[i][1], hit[i][0] + 0.3) + 0.35
        nxt = hit[i + 1][0] if i + 1 < n else duration
        hit[i][1] = max(hit[i][0], min(own, nxt))

    paras = [[] for _ in ep["paras"]]
    for (pi, text, _), (st, en) in zip(sents, hit):
        paras[pi].append([text, round(st, 2), round(en, 2)])
    return {"id": ep["id"], "duration": round(duration, 2),
            "coverage": round(matched / max(1, len(off)), 3), "paras": paras}


def build():
    import build as b
    b.main()


def load_model(name, device):
    add_cuda_dlls()
    from faster_whisper import WhisperModel
    tries = [("cuda", "float16"), ("cpu", "int8")] if device == "auto" else \
            [(device, "float16" if device == "cuda" else "int8")]
    last = None
    for dev, ct in tries:
        try:
            m = WhisperModel(name, device=dev, compute_type=ct)
            # tiny smoke test so missing CUDA libs fail here rather than mid-run
            import numpy as np
            list(m.transcribe(np.zeros(16000, dtype=np.float32), language="en")[0])
            print(f"model {name} on {dev}/{ct}")
            return m
        except Exception as e:  # noqa
            print(f"  could not use {dev}: {e}")
            last = e
    raise last


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", type=int, default=0)
    ap.add_argument("--build", action="store_true")
    ap.add_argument("--model", default="small.en")
    ap.add_argument("--device", default="auto")
    ap.add_argument("--redo", action="store_true", help="re-align even if cached")
    a = ap.parse_args()
    if a.build:
        return build()
    CACHE.mkdir(parents=True, exist_ok=True)
    eps = json.loads((DATA / "episodes.json").read_text("utf-8"))
    todo = [e for e in eps if a.redo or not (CACHE / f"{e['id']}.json").exists()]
    if a.only:
        todo = todo[:a.only]
    print(f"{len(todo)} to align")
    if todo:
        model = load_model(a.model, a.device)
        tmp = tempfile.mkdtemp(prefix="voa-align-")
        for i, ep in enumerate(todo, 1):
            t0 = time.time()
            try:
                r = align_episode(model, ep, tmp)
                (CACHE / f"{ep['id']}.json").write_text(json.dumps(r, ensure_ascii=False), "utf-8")
                print(f"[{i}/{len(todo)}] {ep['title'][:50]}  {r['duration']:.0f}s  "
                      f"coverage {r['coverage']:.0%}  ({time.time() - t0:.0f}s)", flush=True)
            except Exception as e:  # noqa
                print(f"[{i}/{len(todo)}] FAILED {ep['id']}: {e}", flush=True)
    build()


if __name__ == "__main__":
    main()
