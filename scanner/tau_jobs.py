"""Conservative public TAU Group-D adapter; no application submission or writes."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from html.parser import HTMLParser
import re
from urllib.parse import parse_qs, urlencode, urljoin, urlsplit
from zoneinfo import ZoneInfo

from jobs_scan import fetch_html, plain

HOST = "physics-h.tau.ac.il"
ROOT = "https://" + HOST
LISTING = ROOT + "/positions"
ROLE_PATH = re.compile(r"/position/(jb-[0-9]{2,7})/(20[0-9]{2})/?\Z", re.I)
ROLE_ALIAS = re.compile(r"/(jb-[0-9]{2,7})/(20[0-9]{2})/position/?\Z", re.I)
CODE = re.compile(r"\bJB-[0-9]{2,7}\b", re.I)
CARD = re.compile(r"מחשוב|מערכות\s+מידע|תמיכ[הת]\s+טכנית|אינטגרצי|תוכנה|אנדרואיד|\b(?:IT Support|Help Desk|Software Engineer|Android)\b", re.I)
SUPPORT = re.compile(r"מחשוב|מערכות\s+מידע|תמיכה|תפעול|תקלות|\b(?:IT Support|Help Desk)\b", re.I)
DEV = re.compile(r"מפתח|מתכנת|תוכניתן|אנדרואיד|\b(?:software engineer|developer|Android)\b", re.I)
QA = re.compile(r"\b(?:QA|SDET|Quality Assurance|Test Automation)\b|בדיקות תוכנה|בודק(?:ת|/ת)? תוכנה", re.I)


class Table(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows = []
        self.row = None
        self.cell = None
        self.links = []
        self.headers = []
        self.file_inputs = 0
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "tr":
            self.row = []
        elif tag in ("td", "th") and self.row is not None:
            self.cell = [tag, [], []]
        elif tag == "a" and isinstance(attrs.get("href"), str):
            href = attrs["href"]
            self.links.append(href)
            if self.cell is not None:
                self.cell[2].append(href)
        elif tag == "input" and attrs.get("type", "").casefold() == "file":
            self.file_inputs += 1
    def handle_data(self, data):
        if self.cell is not None:
            self.cell[1].append(data)
    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.row is not None and self.cell is not None:
            kind, spans, links = self.cell
            self.row.append((plain(" ".join(spans)), links))
            if kind == "th":
                self.headers.append(self.row[-1][0])
            self.cell = None
        elif tag == "tr" and self.row is not None:
            self.rows.append(self.row)
            self.row = None
            self.cell = None


def parse(html):
    p = Table()
    p.feed(html)
    p.close()
    return p


def _same_site(base, value):
    if not isinstance(value, str) or any(ord(c) < 32 for c in value) or "\\" in value:
        return None
    try:
        p = urlsplit(urljoin(base, value))
        if p.scheme == "https" and p.netloc == HOST and not p.fragment:
            return p
    except ValueError:
        pass
    return None


def _deadline(value):
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(20\d{2})", value)
    if not m:
        return None
    try:
        day, month, year = map(int, m.groups())
        return date(year, month, day)
    except ValueError:
        return None


def form_link(details, href, role, code, year):
    p = _same_site(details, href)
    if not p or p.path != "/candidate_for_position":
        return None
    q = parse_qs(p.query, keep_blank_values=True)
    if any(len(v) != 1 for v in q.values()) or set(q) - {"id", "title", "mail"}:
        return None
    job_key = q.get("id", [""])[0]
    title = plain(q.get("title", [""])[0])
    if not re.fullmatch(fr"{year}/פרסום/{re.escape(code)}", job_key, re.I):
        return None
    if code not in title.upper() or title != plain(role):
        return None
    # The raw href can contain Hebrew, slashes and spaces. Re-encode through a
    # structured query instead of placing an untrusted literal in the request.
    return ROOT + p.path + "?" + urlencode({k: v[0] for k, v in q.items()})


def discover(now, get_html=fetch_html):
    """Return verified leads only, plus counts. Caller deduplicates before persistence."""
    if now.tzinfo is None:
        raise ValueError("timezone-aware current time required")
    today = now.astimezone(ZoneInfo("Asia/Jerusalem")).date()
    stats = {"listing_verified": 0, "eligible_rows": 0, "verified_forms": 0, "holds": 0}
    try:
        index = parse(get_html(LISTING))
    except (OSError, ValueError, TypeError, KeyError):
        return {"leads": [], "complete": False, "stats": stats}
    headers = " ".join(index.headers)
    if "פנימי/חיצוני" not in headers or "מועד אחרון" not in headers:
        return {"leads": [], "complete": False, "stats": stats}
    stats["listing_verified"] = 1
    check = {}
    for row in index.rows:
        texts = [x[0] for x in row]
        if len(row) < 4 or texts[2] not in ("חיצוני", "פנימי/חיצוני"):
            continue
        role = texts[0]
        deadline = _deadline(texts[3])
        if not CARD.search(role) or QA.search(role) or not deadline or deadline < today:
            continue
        codes = set(x.upper() for x in CODE.findall(role))
        if len(codes) != 1:
            stats["holds"] += 1
            continue
        code, = codes
        for href in row[0][1]:
            p = _same_site(LISTING, href)
            match = (ROLE_PATH.fullmatch(p.path) or ROLE_ALIAS.fullmatch(p.path)) if p and not p.query else None
            if match and match.group(1).upper() == code:
                check[code] = (role, deadline, ROOT + p.path, match.group(2))
                break
        else:
            stats["holds"] += 1
    stats["eligible_rows"] = len(check)

    def detail(item):
        code, (role, deadline, url, year) = item
        try:
            html = get_html(url)
            body = plain(html)
            if code not in body.upper() or "תיאור התפקיד" not in body or "מועד אחרון להגשת מועמדות" not in body:
                return None
            if re.search(r"אין להגיש מועמדות|הגשת המועמדות נסגרה|משרה זו נסגרה", body):
                return None
            if not ((DEV.search(role) and re.search(r"פיתוח|Android|Java|Kotlin|API", body, re.I))
                    or (SUPPORT.search(role) and re.search(r"תמיכה|תפעול|טיפול בתקלות", body))):
                return None
            urls = {f for h in parse(html).links if (f := form_link(url, h, role, code, year))}
            if len(urls) != 1:
                return None
            form, = urls
            page = get_html(form)
            content = plain(page)
            if "הגשת מועמדות למשרה" not in content or code not in content.upper() or role not in content:
                return None
            if not parse(page).file_inputs or re.search(r"הגשת המועמדות נסגרה|המשרה אינה פתוחה", content):
                return None
            return {"company": "אוניברסיטת תל אביב", "role": role,
                    "location": "תל אביב", "source": "official:tau", "requisitionId": code,
                    "detailUrl": url, "url": form, "deadline": deadline.isoformat(),
                    "track": "tech" if DEV.search(role) else "general",
                    "cv": "engineering" if DEV.search(role) else "technical"}
        except (OSError, ValueError, TypeError, KeyError):
            return None

    with ThreadPoolExecutor(max_workers=4) as pool:
        reviewed = list(pool.map(detail, sorted(check.items())[:20]))
    result = [lead for lead in reviewed if lead]
    stats["verified_forms"] = len(result)
    stats["holds"] += len(check) - len(result)
    return {"leads": result, "complete": not stats["holds"], "stats": stats}
