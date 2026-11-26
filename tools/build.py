"""Build the files the web app reads:
  data/index.json      list of stories (metadata, level, Arabic title)
  data/ep/<id>.json    one story: sentences + timings + Arabic + vocabulary + quiz
  data/dict.json       word -> Arabic (for tapping any word)

Usage: python tools/build.py
"""
import hashlib, json, random, re, statistics, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from align import split_sentences, para_text, norm_tokens  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
EPD = DATA / "ep"

try:
    from wordfreq import zipf_frequency
except ImportError:  # level/quiz quality drops but the build still works
    def zipf_frequency(w, lang):
        return 4.0

STOP = set("""a an the and or but if of to in on at by for with from as is are was were be been being it its this that
these those he she they we you i me him her them us my your his our their there here what which who whom whose when where
why how not no do does did have has had will would can could should may might must shall about into over after before
than then so also just very more most some any all each other such only own same too s t now said says say one two three
up out off down again further once because while during until against between through under above below""".split())


def load(p, d=None):
    return json.loads(p.read_text("utf-8")) if p.exists() else d


def level_features(ep, sents):
    words = [w for s in sents for w in norm_tokens(s[0])]
    timed = [s for s in sents if s[1] is not None]
    speak = sum(max(0.0, s[2] - s[1]) for s in timed) if timed else 0
    wpm = len(words) / (speak / 60) if speak > 30 else None
    asl = len(words) / max(1, len(sents))
    content = [w for w in words if w not in STOP and len(w) > 2 and not w.isdigit()]
    rare = sum(1 for w in content if zipf_frequency(w, "en") < 3.6) / max(1, len(content))
    return {"wpm": wpm, "asl": asl, "rare": rare, "nwords": len(words)}


def assign_levels(feats):
    """Combine speech rate, sentence length and vocabulary rarity into a score, split in thirds."""
    keys = ["wpm", "asl", "rare"]
    weights = {"wpm": 0.35, "asl": 0.25, "rare": 0.40}
    stats = {}
    for k in keys:
        vals = [f[k] for f in feats.values() if f[k] is not None]
        stats[k] = (statistics.mean(vals), statistics.pstdev(vals) or 1) if vals else (0, 1)
    score = {}
    for i, f in feats.items():
        s = 0
        for k in keys:
            v = f[k] if f[k] is not None else stats[k][0]
            s += weights[k] * (v - stats[k][0]) / stats[k][1]
        score[i] = s
    ranked = sorted(score, key=score.get)
    n = len(ranked)
    lvl = {}
    for r, i in enumerate(ranked):
        lvl[i] = 1 if r < n / 3 else (2 if r < 2 * n / 3 else 3)
    return lvl, score


def suffix(w):
    for x in ("ing", "ed", "ly", "es", "s"):
        if w.endswith(x):
            return x
    return ""


def quiz_for(ep, sents, kinds, tr, all_defs, rnd):
    qs = []
    # 1) vocabulary meaning (from "Words in This Story")
    ws = [w for w in ep.get("words", []) if w.get("def")]
    rnd.shuffle(ws)
    for w in ws[:2]:
        wrong = [d for d in all_defs if d != w["def"]]
        rnd.shuffle(wrong)
        opts = [w["def"]] + wrong[:3]
        rnd.shuffle(opts)
        qs.append({"type": "vocab", "q": w["w"], "opts": opts, "a": opts.index(w["def"])})

    # 2) listening cloze: hear the sentence, pick the missing word
    story_words = {}
    for s in sents:
        for m in re.finditer(r"\b[a-z][a-z'-]{3,}\b", s[0]):
            story_words.setdefault(m.group(0), zipf_frequency(m.group(0), "en"))
    cands = []
    for i, s in enumerate(sents):
        n = len(s[0].split())
        if s[1] is None or kinds[i] != "t" or not (7 <= n <= 28):
            continue
        best = None
        for m in re.finditer(r"\b[a-z][a-z'-]{3,}\b", s[0]):
            w = m.group(0)
            if w in STOP:
                continue
            z = zipf_frequency(w, "en")
            if 2.5 <= z <= 5.2 and (best is None or z < best[1]):
                best = (m, z)
        if best:
            cands.append((i, best))
    rnd.shuffle(cands)
    for i, (m, z) in cands[:2]:
        w = m.group(0)
        pool = sorted((x for x in story_words if x != w and x not in sents[i][0]),
                      key=lambda x: (suffix(x) != suffix(w), abs(story_words[x] - z)))[:6]
        rnd.shuffle(pool)
        if len(pool) < 3:
            continue
        opts = [w] + pool[:3]
        rnd.shuffle(opts)
        text = sents[i][0][:m.start()] + "_____" + sents[i][0][m.end():]
        qs.append({"type": "cloze", "q": text, "si": i, "opts": opts, "a": opts.index(w)})

    # 3) meaning of a whole sentence (choose the right Arabic translation)
    longs = [i for i, s in enumerate(sents) if kinds[i] == "t" and len(s[0].split()) >= 8 and tr.get(s[0])]
    if len(longs) >= 4:
        i = rnd.choice(longs)
        others = [tr[sents[j][0]] for j in longs if j != i]
        rnd.shuffle(others)
        opts = [tr[sents[i][0]]] + others[:3]
        rnd.shuffle(opts)
        qs.append({"type": "meaning", "q": sents[i][0], "si": i, "opts": opts, "a": opts.index(tr[sents[i][0]])})
    return qs


def main():
    eps = load(DATA / "episodes.json", [])
    EPD.mkdir(parents=True, exist_ok=True)
    all_defs = [w["def"] for e in eps for w in e.get("words", []) if w.get("def")]
    built, feats = [], {}
    for ep in eps:
        al = load(DATA / "align" / f"{ep['id']}.json")
        tr = load(DATA / "tr" / f"{ep['id']}.json", {"s": {}})
        paras, flat, kinds = [], [], []
        for pi, p in enumerate(ep["paras"]):
            kind = "h" if "h" in p else ("c" if "c" in p else "t")
            if al and pi < len(al["paras"]) and al["paras"][pi]:
                ss = [list(s) for s in al["paras"][pi]]
            else:
                ss = [[x, None, None] for x in split_sentences(para_text(p))]
            for s in ss:
                s.append(tr["s"].get(s[0], ""))
                flat.append(s)
                kinds.append(kind)
            paras.append({"k": kind, "s": ss})
        words = [dict(w, ar=tr.get("vw", {}).get(w["w"], ""), def_ar=tr.get("defs", {}).get(w["def"], ""))
                 for w in ep.get("words", [])]
        feats[ep["id"]] = level_features(ep, flat)
        rnd = random.Random(int(hashlib.md5(str(ep["id"]).encode()).hexdigest()[:8], 16))
        quiz = quiz_for(ep, flat, kinds, tr["s"], all_defs, rnd)
        built.append((ep, paras, words, quiz, al, tr))

    levels, score = assign_levels(feats)
    index = []
    for ep, paras, words, quiz, al, tr in built:
        f = feats[ep["id"]]
        meta = {
            "id": ep["id"], "url": ep["url"], "title": ep["title"], "title_ar": tr.get("title", ""),
            "date": ep["date"], "section": ep["section"], "image": ep["image"], "summary": ep["summary"],
            "summary_ar": tr.get("summary", ""), "mp3": ep["mp3"], "duration": al["duration"] if al else None,
            "synced": bool(al), "level": levels[ep["id"]], "score": round(score[ep["id"]], 3),
            "wpm": round(f["wpm"]) if f["wpm"] else None, "nwords": f["nwords"], "nquiz": len(quiz),
        }
        index.append(meta)
        full = dict(meta, paras=paras, words=words, quiz=quiz)
        (EPD / f"{ep['id']}.json").write_text(json.dumps(full, ensure_ascii=False, separators=(",", ":")), "utf-8")

    (DATA / "index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")), "utf-8")
    d = load(DATA / "dict_ar.json", {})
    (DATA / "dict.json").write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), "utf-8")
    old = DATA / "episodes.js"
    if old.exists():
        old.unlink()
    lv = [m["level"] for m in index]
    print(f"built {len(index)} stories  (levels 1/2/3: {lv.count(1)}/{lv.count(2)}/{lv.count(3)}), "
          f"{sum(m['synced'] for m in index)} synced, dict {len(d)} words, "
          f"{sum(1 for _, p, *_ in built if any(s[3] for x in p for s in x['s']))} translated")


if __name__ == "__main__":
    main()
