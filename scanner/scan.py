#!/usr/bin/env python3
"""Fetch public employer listings only. Output leads, never write to the board."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import html
import json
from pathlib import Path
import re
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

API = {
    "greenhouse": "https://boards-api.greenhouse.io/v1/boards/{}/jobs?content=true",
    "ashby": "https://api.ashbyhq.com/posting-api/job-board/{}",
}
TITLE = re.compile(r"\b(android|kotlin|mobile|sdk|solutions? engineer|integration|implementation|forward deployed|fde|technical support|product support|application support|technical operations|noc|help desk)\b|אנדרואיד|אינטגרצי|הטמעה|תמיכה אפליקטיבי|תפעול מערכות", re.I)
QA_TITLE = re.compile(r"^(?:(?:senior|junior|lead|staff|principal)\s+)*(?:qa\b|sdet\b|quality assurance\b|software tester\b|manual tester\b|test automation\b)|^בדיקות תוכנה|^בודק[ת/]? תוכנה", re.I)
MOBILE = re.compile(r"\b(android sdk|mobile sdk|client sdk|jetpack compose|ble|mobile payments|mobile integration)\b", re.I)
LANGUAGE = re.compile(r"\b(kotlin|java)\b", re.I)
API_SKILL = re.compile(r"\b(rest api(?:s)?|json|webhook(?:s)?)\b|ממשקי api", re.I)
OP_SKILL = re.compile(r"\b(integration|implementation|troubleshooting|postman|sql|production debugging)\b|אינטגרצי|הטמעה|פתרון תקלות", re.I)
LIMIT = 12 * 1024 * 1024

def plain(value):
    return ' '.join(html.unescape(re.sub("<[^>]+>", " ", html.unescape(str(value or "")))).split())

def provenance(title, body, include):
    if QA_TITLE.search(title):
        return None
    if TITLE.search(title):
        return "title"
    if include and ((LANGUAGE.search(body) and MOBILE.search(body)) or (API_SKILL.search(body) and OP_SKILL.search(body))):
        return "description"
    return None

def normalize(kind, key, company, row, include):
    title = plain(row.get("title"))
    if kind == "ashby":
        if row.get("isListed") is False:
            return None
        link = row.get("jobUrl")
        key_id = row.get("id") or (link or "").rstrip("/").rsplit("/", 1)[-1]
        location = row.get("location")
        body = row.get("descriptionPlain") or row.get("descriptionHtml")
    else:
        link = row.get("absolute_url")
        key_id = row.get("id")
        raw_location = row.get("location")
        location = raw_location.get("name") if isinstance(raw_location, dict) else raw_location
        body = row.get("content")
    loc = plain(location)
    # Listings without a visible location are left for manual searches.
    if not re.search(r"Israel|Tel.?Aviv|Herzliya|Ramat Gan|Ra.anana|Petah Tikva|Givatayim|Bnei Brak|Holon|Rishon|Kfar Saba|Remote|ישראל|תל אביב|הרצליה|רמת גן|רעננה|פתח תקווה|חולון", loc, re.I):
        return None
    match = provenance(title, plain(body), include)
    if not (match and key_id and isinstance(link, str) and urlsplit(link).scheme == "https" and urlsplit(link).hostname):
        return None
    return {"id": str(key_id), "company": company, "role": title, "title": title, "url": link,
            "location": loc, "source": f"{kind}:{key}", "matchSource": match}

def get_feed(entry, include):
    kind, key, company = entry
    if not re.fullmatch(r"[a-zA-Z0-9_-]+", key):
        return {"company": company, "error": "invalid source slug"}, []
    url = API[kind].format(key)
    try:
        headers = {"Accept": "application/json", "User-Agent": "JobTrackerPublicFeed/1.0"}
        with urlopen(Request(url, headers=headers), timeout=8) as response:
            data = response.read(LIMIT + 1)
        if len(data) > LIMIT:
            raise ValueError("feed exceeds size limit")
        rows = json.loads(data)["jobs"]
        if not isinstance(rows, list):
            raise ValueError("unexpected feed format")
        candidates = [lead for row in rows if isinstance(row, dict)
                      if (lead := normalize(kind, key, company, row, include))]
        return {"company": company, "source": f"{kind}:{key}", "postings": len(rows), "matched": len(candidates)}, candidates
    except (OSError, ValueError, TypeError, KeyError) as e:
        reason = f"HTTP {e.code}" if isinstance(getattr(e, "code", None), int) else type(e).__name__
        return {"company": company, "source": f"{kind}:{key}", "error": reason}, []

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--group", required=True, choices="ABCD")
    ap.add_argument("--include-description", action="store_true")
    args = ap.parse_args()
    config = json.loads(Path(__file__).with_name("registry.json").read_text())[args.group]
    found, reports = {}, []
    with ThreadPoolExecutor(max_workers=6) as pool:
        for report, leads in pool.map(lambda entry: get_feed(entry, args.include_description), config["feeds"]):
            reports.append(report)
            found.update({(lead["source"], lead["id"]): lead for lead in leads})
    items = list(found.values())
    print(json.dumps({"group": args.group, "recoveryRegistry": True, "sources": reports,
          "coveredFeeds": sum("error" not in r for r in reports),
          "postings": sum(r.get("postings", 0) for r in reports),
          "descriptionOnly": sum(c["matchSource"] == "description" for c in items),
          "careerPages": config["careerPages"], "candidates": items}, ensure_ascii=False))

if __name__ == "__main__":
    main()
