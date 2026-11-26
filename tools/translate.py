"""Translate every sentence, title and word to Arabic with NLLB-200 (CTranslate2, runs locally).

Usage:  python tools/translate.py            # translate whatever is missing
Caches: data/tr/<id>.json  (sentences, title, summary, vocab definitions)
        data/dict_ar.json  (single words -> Arabic)
"""
import json, re, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from align import split_sentences, para_text, add_cuda_dlls  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TR = DATA / "tr"
DICT = DATA / "dict_ar.json"
MODEL_REPO = "JustFrederik/nllb-200-distilled-1.3B-ct2-int8"


class NLLB:
    def __init__(self):
        add_cuda_dlls()
        import ctranslate2, sentencepiece as spm
        from huggingface_hub import snapshot_download
        path = snapshot_download(MODEL_REPO, allow_patterns=["config.json", "model.bin", "sentencepiece.bpe.model",
                                                             "shared_vocabulary.txt"])
        self.sp = spm.SentencePieceProcessor(model_file=str(Path(path) / "sentencepiece.bpe.model"))
        try:
            self.tr = ctranslate2.Translator(path, device="cuda", compute_type="int8_float16")
            print("translator on cuda")
        except Exception as e:  # noqa
            print("cuda unavailable, using cpu:", e)
            self.tr = ctranslate2.Translator(path, device="cpu", compute_type="int8")

    def __call__(self, texts, batch=32, beam=4):
        out = []
        for i in range(0, len(texts), batch):
            chunk = texts[i:i + batch]
            src = [["eng_Latn"] + self.sp.encode(t, out_type=str)[:400] + ["</s>"] for t in chunk]
            res = self.tr.translate_batch(src, target_prefix=[["arb_Arab"]] * len(src), beam_size=beam,
                                          max_decoding_length=512, repetition_penalty=1.1)
            for r in res:
                toks = [t for t in r.hypotheses[0][1:] if t not in ("arb_Arab", "</s>")]
                out.append(self.sp.decode(toks).strip())
        return out


def episode_sentences(ep):
    """Same sentence split as the aligner (prefer the aligned text when present)."""
    f = DATA / "align" / f"{ep['id']}.json"
    al = json.loads(f.read_text("utf-8")) if f.exists() else None
    out = []
    for pi, p in enumerate(ep["paras"]):
        if al and pi < len(al["paras"]) and al["paras"][pi]:
            out += [s[0] for s in al["paras"][pi]]
        else:
            out += split_sentences(para_text(p))
    return out


WORD_RE = re.compile(r"[A-Za-z][A-Za-z'’-]*[A-Za-z]|[A-Za-z]")


def main():
    TR.mkdir(parents=True, exist_ok=True)
    eps = json.loads((DATA / "episodes.json").read_text("utf-8"))
    model = None

    # ---- sentences, titles, vocab definitions per story ----
    for n, ep in enumerate(eps, 1):
        f = TR / f"{ep['id']}.json"
        cache = json.loads(f.read_text("utf-8")) if f.exists() else {"s": {}}
        sents = episode_sentences(ep)
        need = [s for s in sents if s not in cache["s"]]
        extra = {"title": ep["title"], "summary": ep.get("summary", "")}
        extra_need = {k: v for k, v in extra.items() if v and cache.get(k + "_src") != v}
        defs = [w["def"] for w in ep.get("words", []) if w.get("def")]
        wds = [w["w"] for w in ep.get("words", [])]
        cache.setdefault("defs", {})
        cache.setdefault("vw", {})
        need_defs = [d for d in defs if d not in cache["defs"]]
        need_vw = [w for w in wds if w not in cache["vw"]]
        if not (need or extra_need or need_defs or need_vw):
            continue
        if model is None:
            model = NLLB()
        t0 = time.time()
        if need:
            for s, a in zip(need, model(need)):
                cache["s"][s] = a
        for k, v in extra_need.items():
            cache[k] = model([v])[0]
            cache[k + "_src"] = v
        if need_defs:
            for d, a in zip(need_defs, model(need_defs)):
                cache["defs"][d] = a
        if need_vw:
            for w, a in zip(need_vw, model(need_vw, beam=5)):
                cache["vw"][w] = a
        f.write_text(json.dumps(cache, ensure_ascii=False), "utf-8")
        print(f"[{n}/{len(eps)}] {ep['title'][:50]}  {len(need)} sentences ({time.time() - t0:.0f}s)", flush=True)

    # ---- single words dictionary ----
    d = json.loads(DICT.read_text("utf-8")) if DICT.exists() else {}
    words = set()
    for ep in eps:
        for s in episode_sentences(ep):
            for w in WORD_RE.findall(s):
                w = w.replace("’", "'").lower()
                if w.endswith("'s"):
                    w = w[:-2]
                if len(w) > 1 or w in ("a", "i"):
                    words.add(w)
    need = sorted(w for w in words if w not in d)
    if need:
        if model is None:
            model = NLLB()
        print(f"translating {len(need)} words…", flush=True)
        for i in range(0, len(need), 512):
            chunk = need[i:i + 512]
            for w, a in zip(chunk, model(chunk, batch=64, beam=5)):
                d[w] = a
            DICT.write_text(json.dumps(d, ensure_ascii=False, sort_keys=True), "utf-8")
            print(f"  words {min(i + 512, len(need))}/{len(need)}", flush=True)
    print(f"dictionary: {len(d)} words")


if __name__ == "__main__":
    main()
