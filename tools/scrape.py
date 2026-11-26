"""Collect VOA Learning English stories (audio + transcript) into data/episodes.json.

Usage:  python tools/scrape.py --limit 100 [--pages 3]
Incremental: stories already in data/episodes.json are not fetched again.
"""
import argparse, html, json, re, sys, time, urllib.request
from html.parser import HTMLParser
from pathlib import Path

BASE = "https://learningenglish.voanews.com"
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "episodes.json"

SECTIONS = {
    3521: "As It Is",
    1581: "American Stories",
    986: "Arts & Culture",
    955: "Health & Lifestyle",
    1579: "Science & Technology",
    987: "Words & Their Stories",
    4456: "Everyday Grammar",
    5535: "Ask a Teacher",
    7468: "Education Tips",
}

SKIP = re.compile(r"^(No media source currently available|Share|See comments|Follow us|Embed|"
                  r"Direct link|Pop-out player|\d+ kbps \| MP3|Quiz\b.*|_+|\W*)$", re.I)


def get(url, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (learning-player)"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read().decode("utf-8", "replace")
        except Exception as e:  # noqa
            if i == tries - 1:
                print("  ! failed", url, e, file=sys.stderr)
                return ""
            time.sleep(2)


class Body(HTMLParser):
    """Collect block texts (p, h2-h4, li) inside the first div.wsw."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.depth = 0      # div depth inside wsw (0 = outside)
        self.blocks = []    # (tag, text, html-ish with <b>)
        self.cur = None
        self.skip = 0       # inside script/style/figure

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if self.depth == 0:
            if tag == "div" and "wsw" in (a.get("class") or "").split():
                self.depth = 1
            return
        if tag == "div":
            self.depth += 1
        if tag in ("script", "style", "figure", "figcaption", "noscript"):
            self.skip += 1
        if self.skip:
            return
        if tag in ("p", "h2", "h3", "h4", "li"):
            self.cur = [tag, ""]
        elif tag in ("strong", "b") and self.cur is not None:
            self.cur[1] += "\u0001"
        elif tag == "br" and self.cur is not None:
            self.cur[1] += " "

    def handle_endtag(self, tag):
        if self.depth == 0:
            return
        if tag in ("script", "style", "figure", "figcaption", "noscript") and self.skip:
            self.skip -= 1
            return
        if tag in ("strong", "b") and self.cur is not None:
            self.cur[1] += "\u0002"
        if self.cur is not None and tag == self.cur[0]:
            t = re.sub(r"\s+", " ", self.cur[1]).strip()
            if t:
                self.blocks.append((self.cur[0], t))
            self.cur = None
        if tag == "div":
            self.depth -= 1

    def handle_data(self, data):
        if self.depth and not self.skip and self.cur is not None:
            self.cur[1] += data


def meta(s, prop):
    m = re.search(r'<meta content="([^"]*)" (?:property|name)="%s"' % re.escape(prop), s)
    return html.unescape(m.group(1)).strip() if m else ""


def parse_article(aid, url, section):
    s = get(BASE + url)
    if not s:
        return None
    mp3s = re.findall(r'https://voa-audio[^"\s]*?\.mp3', s)
    if not mp3s:
        return None
    hq = [m for m in mp3s if "_hq" in m]
    mp3 = hq[0] if hq else mp3s[0]
    title = re.search(r"<h1[^>]*>\s*(.*?)\s*</h1>", s, re.S)
    title = html.unescape(re.sub(r"<[^>]+>", "", title.group(1))).strip() if title else meta(s, "og:title")
    d = re.search(r'datetime="([^"]+)"', s)
    date = html.unescape(d.group(1))[:10] if d else ""

    p = Body()
    p.feed(s)
    paras, words, in_words = [], [], False
    for tag, t in p.blocks:
        plain = t.replace("\u0001", "").replace("\u0002", "").strip()
        if SKIP.match(plain):
            continue
        if re.match(r"^(Words in This Story|Words in this story)$", plain, re.I):
            in_words = True
            continue
        if in_words:
            if tag.startswith("h") or re.match(r"^(We want to hear from you|What do you think|Quiz)", plain, re.I):
                if tag.startswith("h"):
                    in_words = False
                    continue
                break
            m = re.match(r"^\u0001\s*([^\u0002]+?)\s*\u0002\s*[–—-]?\s*(.*)$", t)
            if m:
                w = m.group(1).strip(" –—-")
                rest = m.group(2).replace("\u0001", "").replace("\u0002", "").strip(" –—-")
                pos = re.match(r"^((?:n|v|adj|adv|prep|conj|phrasal v|idiom|expression|noun|verb)\.(?:\s*phrase)?)\s*", rest)
                words.append({"w": w, "pos": pos.group(1) if pos else "", "def": rest[pos.end():] if pos else rest})
            continue
        if tag.startswith("h"):
            paras.append({"h": plain})
        elif re.search(r"(reported|wrote|adapted) (this|it|the) |for VOA Learning English\.?$|^I.m [A-Z][\w.\- ]{2,40}\.$", plain):
            paras.append({"c": plain})
        else:
            paras.append({"t": plain})
    # drop trailing credits like "Copyright ..." and comment prompts
    while paras and "t" in paras[-1] and re.match(r"^(_+|Copyright|We want to hear)", paras[-1]["t"], re.I):
        paras.pop()
    if sum(1 for x in paras if "t" in x) < 2:
        return None
    return {
        "id": aid, "url": BASE + url, "title": title, "date": date, "section": section,
        "image": meta(s, "og:image"), "summary": meta(s, "og:description"),
        "mp3": mp3, "paras": paras, "words": words,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=100)
    ap.add_argument("--pages", type=int, default=3, help="list pages per section")
    a = ap.parse_args()

    old = {e["id"]: e for e in json.loads(OUT.read_text("utf-8"))} if OUT.exists() else {}
    cands = {}
    for zid, name in SECTIONS.items():
        for pg in range(a.pages):
            s = get(f"{BASE}/z/{zid}" + (f"?p={pg}" if pg else ""))
            found = re.findall(r'href="(/a/[a-z0-9-]+/(\d+)\.html)"', s)
            for url, aid in found:
                cands.setdefault(int(aid), (url, name))
            print(f"{name} p{pg}: {len(set(found))} links")
            time.sleep(0.4)
    # VOA ids increase with time -> newest first
    order = sorted(cands, reverse=True)
    eps = dict(old)
    kept = 0
    for aid in order:
        if kept >= a.limit:
            break
        if aid in eps:
            kept += 1
            continue
        url, name = cands[aid]
        e = parse_article(aid, url, name)
        time.sleep(0.4)
        if e:
            eps[aid] = e
            kept += 1
            print(f"+ {e['date']} [{name}] {e['title'][:60]}  ({len(e['paras'])} paras, {len(e['words'])} words)")
    out = sorted(eps.values(), key=lambda e: (e["date"], e["id"]), reverse=True)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1), "utf-8")
    print(f"saved {len(out)} episodes -> {OUT}")


if __name__ == "__main__":
    main()
