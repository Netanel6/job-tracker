"""Bounded public discovery only. Referrals are never verified board mutations."""
import argparse
from html.parser import HTMLParser
import json
import re
from urllib.parse import urljoin, urlsplit

from jobs_scan import fetch_html

SOURCES = {
    "nisha": ("https://www.nisha.co.il/job-high-tech-software/", r"/job/\d+/?"),
    "gotfriends": ("https://www.gotfriends.co.il/jobslobby/software/mobile-programmer/", r"/jobslobby/[^/]+/[^/]+/[^/]+/?"),
    "geektime": ("https://insider.geektime.co.il/jobs/", r"/(?:job|company)/[^/]+/?"),
    "workfinder": ("https://workfinder.co.il/jobs", r"/job/\d+/[^/]+/?"),
}
ATS = {
    "job-boards.greenhouse.io": r"/([a-z0-9_-]+)/jobs/(\d+)(?:/apply)?",
    "boards.greenhouse.io": r"/([a-z0-9_-]+)/jobs/(\d+)(?:/apply)?",
    "job-boards.eu.greenhouse.io": r"/([a-z0-9_-]+)/jobs/(\d+)(?:/apply)?",
    "jobs.ashbyhq.com": r"/([a-z0-9_-]+)/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?:/application)?",
    "www.comeet.com": r"/jobs/([a-z0-9_-]+)/[a-z0-9.]+/[^/]+/([a-z0-9.]+)",
}


class Anchors(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
    def handle_starttag(self, tag, attrs):
        if tag == "a":
            href = dict(attrs).get("href")
            if isinstance(href, str):
                self.links.append(href)


def links(base, html):
    parser = Anchors()
    parser.feed(html)
    for href in parser.links:
        if len(href) > 1500 or any(ord(c) < 33 for c in href) or "\\" in href:
            continue
        try:
            p = urlsplit(urljoin(base, href))
            if p.scheme == "https" and p.hostname and p.netloc == p.hostname:
                yield p._replace(fragment="", query="")
        except ValueError:
            continue


def discover(source, get_html=fetch_html, budget=12):
    """Only fetch known public detail paths; never fetch outbound links here."""
    if not isinstance(budget, int) or not 0 <= budget <= 30:
        raise ValueError("budget must be between 0 and 30")
    # Only the configured public seeds can be selected, including by exact URL.
    source = next((name for name, (url, _) in SOURCES.items() if url == source), source)
    seed, pattern = SOURCES[source]
    host = urlsplit(seed).hostname
    result = {"source": source, "coverage_complete": False, "checked": 0,
              "errors": 0, "details_found": 0, "referrals": []}
    seen, details, refs = set(), [], {}

    def visit(url):
        result["checked"] += 1
        try:
            return list(links(url, get_html(url)))
        except (OSError, ValueError, TypeError):
            result["errors"] += 1
            return []

    def record(page, p):
        pat = ATS.get(p.hostname)
        m = re.fullmatch(pat, p.path.rstrip("/"), re.I) if pat else None
        if not m:
            return
        key = (p.hostname, m[1].casefold(), m[2].casefold())
        kind = ("greenhouse_eu" if p.hostname == "job-boards.eu.greenhouse.io" else
                "greenhouse" if p.hostname.endswith(".greenhouse.io") else
                "ashby" if p.hostname == "jobs.ashbyhq.com" else "comeet")
        refs.setdefault(key, {"source_page": page, "candidate_url": p.geturl(), "kind": kind,
                              "board": key[1], "posting": key[2]})

    for p in visit(seed):
        record(seed, p)
        detail = p.geturl()
        if p.hostname == host and re.fullmatch(pattern, p.path, re.I) and detail not in seen:
            seen.add(detail)
            details.append(detail)
    result["details_found"] = len(details)
    for detail in details[:budget]:
        for p in visit(detail):
            record(detail, p)
    result["referrals"] = list(refs.values())
    return result


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source", choices=SOURCES)
    cli.add_argument("--budget", type=int, default=12)
    args = cli.parse_args()
    print(json.dumps(discover(args.source, budget=args.budget), ensure_ascii=False))
