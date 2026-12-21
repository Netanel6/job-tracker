"""Read-only discovery and validation of supported public ATS feeds.

No Firestore, employer contact, submissions or inferred closing. The caller may
commit returned plans only after independently enforcing the board contract.
"""
from concurrent.futures import ThreadPoolExecutor
from diagnostics import SourceDiagnostics
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import unicodedata
from urllib.parse import parse_qs, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

try:
    from scan import API, API_SKILL, LANGUAGE, MOBILE, OP_SKILL, plain
except ImportError:
    from direct.scan import API, API_SKILL, LANGUAGE, MOBILE, OP_SKILL, plain

ATS = {"greenhouse": {"job-boards.greenhouse.io", "boards.greenhouse.io"},
       "ashby": {"jobs.ashbyhq.com"}}
# Only for canonicalizing already-stored job links. The collector still only
# verifies and emits listings through the existing US Greenhouse API path.
GREENHOUSE_HISTORY_ONLY = {"job-boards.eu.greenhouse.io"}
MAX_ROWS = 3000
MAX_BODY_BYTES = 12 * 1024 * 1024
MAX_MUTATIONS = 25
DIRECTORY = Path(__file__).resolve().parent
SLUG = re.compile(r"[a-zA-Z0-9_-]{1,70}\Z")
UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\Z", re.I)
CITY = re.compile(r"\b(?:tel[ -]?aviv(?:-yafo)?|herzli(?:y|yy)a|ramat gan|ra.{0,2}anana|peta(?:h|ch|kh) tikv[ah]|givatayim|bnei br(?:a|u)k|holon|rishon(?: lezion)?|kfar saba|gush dan|rehovot|hod hasharon|yehud|or yehuda|ramat hasharon|azur|bat yam)\b|תל[ -]אביב|הרצליה|רמת גן|רעננה|פתח תקו[וה]|חולון|ראשון לציון|כפר סבא|גבעתיים|בני ברק|הוד השרון|רחובות|אור יהודה|בת ים", re.I)
ISRAEL = re.compile(r"\bisrael\b|ישראל", re.I)
EXCLUDED_IL = re.compile(r"(?:exclud(?:ed|ing|es)|except|not eligible(?: in)?|no applicants from).{0,20}(?:israel|ישראל)|(?:israel|ישראל).{0,15}(?:excluded|not eligible|not supported)|למעט ישראל", re.I)
REMOTE = re.compile(r"\bremote\b|מרחוק", re.I)
# QA is excluded even when mobile/API strings trigger developer/support matching.
QA_TITLE = re.compile(r"\b(?:qa|sdet|quality assurance|software test(?:er|ing)|test automation|(?:engineer|developer) in test|test engineer|validation engineer|verification engineer)\b|בדיקות תוכנה|בודק[ת/]? תוכנה|אוטומציית בדיקות", re.I)
QA_PRIMARY = re.compile(r"\b(?:join (?:our|the) qa team as|test cases (?:and|&) test plans as (?:the|a) primary|(?:this|the) (?:role|position) (?:focuses|is focused) on (?:quality assurance|test automation|software testing)|primary (?:focus|responsibility) (?:is|will be) (?:quality assurance|test automation|software testing)|as (?:an? )?(?:qa automation engineer|quality assurance engineer|software tester|sdet))\b|מטרת התפקיד.*(?:בדיקות תוכנה|אוטומציית בדיקות)", re.I)
MOBILE_TITLE = re.compile(r"\b(?:android|kotlin|mobile (?:engineer|developer|sdk engineer|software engineer|integration engineer)|client sdk engineer)\b|אנדרואיד", re.I)
SUPPORT_TITLE = re.compile(r"\b(?:(?:application|technical|product|developer|production|it) support|(?:help|service) ?desk|technical operations|noc)\b|תמיכה אפליקטיבי|תמיכה טכנית|תפעול מערכות", re.I)
INTEGRATION_TITLE = re.compile(r"\b(?:integration|implementation|deployment|solutions?|forward deployed|fde|sales) (?:engineer|developer|specialist|architect|analyst)\b|מיישם|מיישמ[ת/]|מהנדס אינטגרצי|הטמעה", re.I)
SENIORITY_GAP = re.compile(r"\b(?:staff|principal|head of|director|senior manager|team lead)\b|ראש צוות|מנהל מחלקה", re.I)
DEV_ROLE = re.compile(r"\b(?:engineer|developer|architect)\b|מפתח|מתכנת|מהנדס", re.I)
OFF_TARGET = re.compile(r"\b(?:director|vice president|head of|account executive|account manager|product manager|sales development representative|sales operations|mechanical engineer|electrical engineer|hardware engineer|recruiter|people partner|designer|marketing|financial analyst)\b", re.I)
CLOSED = re.compile(r"this (?:job|position) (?:is|has been) (?:closed|cancelled|filled)|(?:this|the) (?:job|position) is no longer accepting applications|משרה זו סגורה|משרה זו אינה מקבלת מועמדויות", re.I)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


def _open(url):
    request = Request(url, headers={"Accept": "application/json,text/html;q=0.8",
                                    "User-Agent": "JobTrackerPublicFeed/1.0"})
    return build_opener(NoRedirect()).open(request, timeout=8)


def fetch_json(url):
    with _open(url) as response:
        data = response.read(MAX_BODY_BYTES + 1)
    if len(data) > MAX_BODY_BYTES:
        raise ValueError("oversized")
    return json.loads(data)


def fetch_html(url):
    with _open(url) as response:
        if "html" not in response.headers.get("Content-Type", "").lower():
            raise ValueError("application page is not HTML")
        data = response.read(1024 * 1024 + 1)
    if len(data) > 1024 * 1024:
        raise ValueError("oversized")
    return data.decode("utf-8", "replace")


def text_key(value):
    value = unicodedata.normalize("NFKC", str(value or "")).casefold()
    return " ".join(re.findall(r"[^\W_]+", value))


def safe_url(value):
    if not isinstance(value, str) or len(value) > 1500 or any(ord(c) < 33 for c in value):
        return None
    try:
        p = urlsplit(value)
        if p.scheme == "https" and p.hostname and not p.username and not p.password and p.port is None:
            return p
    except ValueError:
        pass
    return None


def link_key(value):
    p = safe_url(value)
    if not p:
        return None
    path = p.path.casefold().rstrip("/")
    if p.hostname in ATS["greenhouse"] or p.hostname in GREENHOUSE_HISTORY_ONLY:
        m = re.fullmatch(r"/([a-z0-9_-]+)/jobs/([0-9]+)(?:/apply)?", path)
        if m:
            return ("greenhouse", m.group(1), m.group(2))
    # Embedded Greenhouse postings sometimes carry an exact ATS ID as a query param.
    greenhouse_id = parse_qs(p.query).get("gh_jid", [])
    if len(greenhouse_id) == 1 and greenhouse_id[0].isdigit():
        return ("greenhouse-embedded", greenhouse_id[0])
    if p.hostname in ATS["ashby"]:
        m = re.fullmatch(r"/([a-z0-9_-]+)/([0-9a-f-]+)(?:/application)?", path)
        if m and UUID.fullmatch(m.group(2)):
            return ("ashby", m.group(1), m.group(2))
    if p.hostname.endswith(".tau.ac.il"):
        tau = re.fullmatch(r"/(?:position/(jb-[0-9]{2,7})/(20[0-9]{2})|(jb-[0-9]{2,7})/(20[0-9]{2})/position)", path)
        if tau:
            return ("tau", tau[1] or tau[3], tau[2] or tau[4])
        ids = parse_qs(p.query).get("id", [])
        if path == "/candidate_for_position" and len(ids) == 1:
            tau = re.fullmatch(r"(20[0-9]{2})/פרסום/(jb-[0-9]{2,7})", ids[0].casefold())
            if tau:
                return ("tau", tau[2], tau[1])
    # Preserve identity-bearing query params for non-ATS employer URLs.
    query = tuple(sorted((k, tuple(v)) for k, v in parse_qs(p.query).items()
                         if not k.startswith("utm_") and k not in {"ref", "source"}))
    return ("url", p.hostname.casefold().removeprefix("www."), path, query)


def eligibility(location, workplace):
    # "Remote" alone, an Israeli company, or an overseas remote requisition never qualifies.
    if REMOTE.search(location + " " + workplace):
        return not EXCLUDED_IL.search(location) and bool(ISRAEL.search(location) or CITY.search(location))
    return bool(CITY.search(location))


def normalize(kind, slug, company, row, now):
    if not isinstance(row, dict):
        return None, "unsupported"
    role = plain(row.get("title"))
    loc = row.get("location") or ""
    if kind == "greenhouse":
        loc = loc.get("name", "") if isinstance(loc, dict) else loc
        body = plain(row.get("content"))
        job_id = str(row.get("id") or "")
        if not job_id.isdigit() or len(job_id) > 20:
            return None, "unsupported"
        board_link = safe_url(row.get("absolute_url"))
        identity = link_key(row.get("absolute_url"))
        if (not board_link or board_link.hostname in GREENHOUSE_HISTORY_ONLY
                or identity not in {("greenhouse", slug.casefold(), job_id),
                                    ("greenhouse-embedded", job_id)}):
            return None, "unverified"
        url = f"https://job-boards.greenhouse.io/{slug}/jobs/{job_id}"
    elif kind == "ashby":
        if row.get("isListed") is not True:
            return None, "unsupported"
        body = plain(row.get("descriptionPlain") or row.get("descriptionHtml"))
        p = safe_url(row.get("jobUrl"))
        if not p or p.hostname not in ATS["ashby"]:
            return None, "unverified"
        parts = p.path.strip("/").split("/")
        if len(parts) != 2 or parts[0].casefold() != slug.casefold() or not UUID.fullmatch(parts[1]):
            return None, "unverified"
        job_id = parts[1].lower()
        if row.get("id") and str(row["id"]).lower() != job_id:
            return None, "unverified"
        dest = safe_url(row.get("applyUrl"))
        if not dest or dest.hostname not in ATS["ashby"] or dest.path.rstrip("/").casefold() != f"/{slug}/{job_id}/application".casefold():
            return None, "unverified"
        url = f"https://jobs.ashbyhq.com/{slug}/{job_id}/application"
    else:
        return None, "unsupported"
    loc = plain(loc)
    workplace = plain(row.get("workplaceType")) + (" Remote" if row.get("isRemote") is True else "")
    if not role or len(role) > 140 or not loc or len(loc) > 140:
        return None, "unsupported"
    if QA_TITLE.search(role) or QA_PRIMARY.search(body):
        return None, "qa"
    if OFF_TARGET.search(role):
        return None, "role"
    if CLOSED.search(body):
        return None, "closed"
    if not eligibility(loc, workplace):
        return None, "location"
    deadline = row.get("application_deadline")
    if deadline:
        try:
            cutoff = datetime.fromisoformat(str(deadline).replace("Z", "+00:00"))
            if cutoff.tzinfo is None or cutoff <= now:
                return None, "deadline"
        except ValueError:
            return None, "unverified"
    is_mobile = bool(MOBILE_TITLE.search(role))
    is_support = bool(SUPPORT_TITLE.search(role))
    is_integration = bool(INTEGRATION_TITLE.search(role))
    body_mobile = bool(LANGUAGE.search(body) and MOBILE.search(body))
    body_integration = bool(API_SKILL.search(body) and OP_SKILL.search(body))
    if is_mobile and (body_mobile or re.search(r"android|kotlin", role, re.I)):
        track, cv = "tech", "engineering"
        fit = ("חפיפה בפיתוח Android או SDK ובמיומנויות Kotlin/Java." if body_mobile or re.search(r"kotlin", role, re.I)
               else "חפיפה בפיתוח Android; יש לבדוק את שפות הפיתוח במודעה.")
        gap = "יש לבדוק דרישות פלטפורמה, ותק וניסיון מסחרי ספציפי מול המודעה."
        source = "title"
    elif not (is_support or is_integration or is_mobile) and body_mobile and DEV_ROLE.search(role):
        track, cv = "tech", "engineering"
        fit = "תיאור התפקיד משלב Kotlin/Java עם SDK או יכולות מובייל."
        gap = "יש לוודא שהמובייל הוא חלק מרכזי בתפקיד ולבדוק את שאר דרישות המודעה."
        source = "description"
    elif body_integration and (is_support or is_integration or DEV_ROLE.search(role)):
        # Web engineering alone is not an integration or support role.
        if not (is_support or is_integration) and not re.search(
                r"integrat(?:ion|ing)|implementation|troubleshoot|production debug|אינטגרצי|הטמעה", body, re.I):
            return None, "match"
        track, cv = ("tech", "engineering") if (not is_support and DEV_ROLE.search(role) and
                        re.search(r"developer|פיתוח|(?:build|develop) (?:api|integration|software)", role + " " + body, re.I)) else ("general", "technical")
        fit = "תיאור התפקיד משלב API עם אינטגרציה, יישום או פתרון תקלות."
        gap = "יש לבדוק דרישות כלים, תחום, ותק וניסיון מול לקוחות לפי המודעה."
        source = "title" if is_support or is_integration else "description"
    elif is_support and re.search(r"troubleshoot|diagnos|incident|help desk|technical support|תמיכה|תקלות", body, re.I):
        track, cv = "general", "technical"
        fit = "חפיפה באבחון תקלות או בתמיכה במערכות."
        gap = "יש לבדוק דרישות סביבת עבודה, שירות לקוחות וותק לפי המודעה."
        source = "title"
    else:
        return None, "match"
    if SENIORITY_GAP.search(role):
        gap = "נדרשת בחינה של רמת הבכירות והיקף האחריות, בנוסף לדרישות המודעה."
    return {"target_id": f"{kind}-{slug.lower()}-{job_id}",
            "job_id": job_id, "match": source, "data": {
        "company": company, "role": role, "track": track, "location": loc,
        "cv": cv, "fit": fit, "gap": gap, "url": url,
        "source": f"{kind}:{slug}", "addedAt": now.isoformat().replace("+00:00", "Z"),
    }}, None


def _valid_apply(kind, slug, lead, get_json, get_html):
    jid = lead["job_id"]
    if kind == "greenhouse":
        details = get_json(f"https://boards-api.greenhouse.io/v1/boards/{slug}/jobs/{jid}?questions=true")
        if not isinstance(details, dict):
            return False
        return (str(details.get("id")) == jid and
                text_key(details.get("title")) == text_key(lead["data"]["role"]) and
                isinstance(details.get("questions"), list) and bool(details["questions"]) and
                not CLOSED.search(plain(details.get("content"))))
    # Ashby's public feed provides an explicit same-board application route. Require
    # it to respond successfully and avoid accepting a known closure/error marker.
    body = get_html(lead["data"]["url"])
    return bool(body) and not CLOSED.search(plain(body))


def _board_keys(board):
    docs, links, provider_ids = set(), set(), set()
    for scope in ("openings", "applications"):
        for record in board.get(scope, ()):
            if not isinstance(record, dict):
                continue
            if record.get("id"):
                docs.add(str(record["id"]).casefold())
            value = record.get("value")
            if not isinstance(value, dict):
                continue
            urls = [value.get(name) for name in ("url", "jobUrl", "applyUrl", "applicationUrl")]
            if isinstance(value.get("links"), list):
                urls.extend(x.get("url") if isinstance(x, dict) else x for x in value["links"])
            company = text_key(value.get("company"))
            discovered_ids = set()
            for url in urls:
                key = link_key(url)
                if key:
                    links.add(key)
                    if key[0] in ATS:
                        discovered_ids.add(key[2])
                    if key[0] in {"greenhouse-embedded", "tau"}:
                        discovered_ids.add(key[1])
            for field in ("jobId", "sourceId", "postingId", "requisitionId"):
                raw = value.get(field)
                if isinstance(raw, (str, int)) and str(raw):
                    discovered_ids.add(str(raw).casefold())
            # Legacy IDs often end in provider IDs. Scope these matches to employer.
            legacy_id = str(record.get("id") or "")
            match = re.search(r"[-_:]([0-9]{5,20})\Z", legacy_id)
            if match:
                discovered_ids.add(match.group(1))
            if company:
                provider_ids.update((company, x) for x in discovered_ids)
    return docs, links, provider_ids


def collect(board, now, group, *, registry=None, get_json=fetch_json, get_html=fetch_html):
    if group not in "ABCD" or len(group) != 1 or now.tzinfo is None:
        raise ValueError("invalid rotation/time")
    now = now.astimezone(timezone.utc)
    if registry is None:
        file = DIRECTORY / "registry.json"
        if not file.exists():
            file = DIRECTORY.parent / "direct" / "registry.json"
        registry = json.loads(file.read_text())
    config = registry[group]
    entries = config["feeds"]
    from public_referrals import SOURCES, discover
    public_pages = [url for url in config["careerPages"] if any(url == row[0] for row in SOURCES.values())]
    stats = {
        "feeds_configured": len(entries), "feeds_verified": 0, "feed_errors": 0,
        "postings": 0, "title_matches": 0, "description_matches": 0,
        "duplicates": 0, "applications_verified": 0, "application_checks_failed": 0,
        "manual_sources_uncovered": len(config["careerPages"]),
    }

    # Include inactive rotation groups and listed pages without adapters explicitly.
    diagnostics = {}
    for rotation, cfg in registry.items():
        for kind, slug, _ in cfg["feeds"]:
            key = f"{kind}:{slug.casefold()}"
            if key not in diagnostics or rotation == group:
                diagnostics[key] = SourceDiagnostics(key, "feed", rotation == group)
        for url in cfg["careerPages"]:
            supported = url in {r[0] for r in SOURCES.values()} or url == "https://physics-h.tau.ac.il/positions"
            kind = "official" if url == "https://physics-h.tau.ac.il/positions" else "referral"
            if url not in diagnostics or rotation == group:
                diagnostics[url] = SourceDiagnostics(url, kind, rotation == group, supported)
    mutation_sources = {}

    def feed(entry, diagnostic=None):
        kind, slug, _ = entry
        try:
            if kind not in ATS or not SLUG.fullmatch(slug):
                return None
            reader = diagnostic.read(get_json) if diagnostic else get_json
            data = reader(API[kind].format(slug))
            rows = data.get("jobs") if isinstance(data, dict) else None
            if not isinstance(rows, list) or len(rows) > MAX_ROWS:
                return None
            expected = data.get("meta")
            if isinstance(expected, dict) and isinstance(expected.get("total"), int) and expected["total"] != len(rows):
                return None
            return rows
        except (OSError, ValueError, TypeError, KeyError):
            return None

    candidates, mutations, holds = [], [], 0
    docs, links, provider_ids = _board_keys(board)
    with ThreadPoolExecutor(max_workers=6) as pool:
        for (kind, slug, company), rows in zip(entries, pool.map(
                lambda entry: feed(entry, diagnostics[f"{entry[0]}:{entry[1].casefold()}"]), entries)):
            diagnostic = diagnostics[f"{kind}:{slug.casefold()}"]
            diagnostic.finish(rows is not None)
            counts = diagnostic.value
            if rows is None:
                stats["feed_errors"] += 1
                continue
            stats["feeds_verified"] += 1
            stats["postings"] += len(rows)
            counts["postings"] += len(rows)
            for row in rows:
                lead, why = normalize(kind, slug, company, row, now)
                if not lead:
                    holds += int(why == "unverified")
                    counts["rejections"][why] += 1
                    continue
                m = lead["data"]
                link = link_key(m["url"])
                external = (text_key(m["company"]), lead["job_id"])
                if lead["target_id"].casefold() in docs or link in links or external in provider_ids:
                    stats["duplicates"] += 1
                    counts["duplicates"] += 1
                    continue
                stats[f'{lead["match"]}_matches'] += 1
                counts["matched"] += 1
                candidates.append((kind, slug, lead, diagnostic))

        # Aggregators are referral discovery only; an exact official ATS
        # listing still needs company, identity, eligibility and application checks.
        stats.update(public_pages_checked=0, public_errors=0, referral_feeds_verified=0)
        known = {(kind, slug.casefold()): (slug, company)
                 for cfg in registry.values() for kind, slug, company in cfg["feeds"]}
        ref_seen = set()
        public_reports = pool.map(lambda url: discover(
            url, get_html=diagnostics[url].read(get_html), budget=2), public_pages)
        for url, report in zip(public_pages, public_reports):
            diagnostic = diagnostics[url]
            counts = diagnostic.value
            diagnostic.finish(report["checked"] > report["errors"])
            counts["detailsFound"] = report["details_found"]
            counts["detailsChecked"] = max(0, report["checked"] - 1)
            counts["postings"] = len(report["referrals"])
            counts["deferred"] += max(0, report["details_found"] - counts["detailsChecked"])
            stats["public_pages_checked"] += report["checked"]
            stats["public_errors"] += report["errors"]
            for ref in report["referrals"]:
                kind, key, posting = ref["kind"], ref["board"], ref["posting"]
                ref_id = (kind, key, posting)
                if ref_id in ref_seen:
                    counts["duplicates"] += 1
                    continue
                if len(ref_seen) >= 8:
                    counts["deferred"] += 1
                    continue
                if kind not in ATS or not SLUG.fullmatch(key) or len(posting) > 36:
                    counts["rejections"]["unsupported_provider"] += 1
                    continue
                ref_seen.add(ref_id)
                slug, employer = known.get((kind, key), (key, None))
                if employer is None and kind != "greenhouse":
                    counts["rejections"]["unverified"] += 1
                    holds += 1
                    continue
                rows = feed((kind, slug, employer), diagnostic)
                if rows is None:
                    stats["public_errors"] += 1
                    counts["rejections"]["unverified"] += 1
                    continue
                if kind == "greenhouse":
                    exact = [r for r in rows if isinstance(r, dict) and str(r.get("id")) == posting]
                else:
                    exact = [r for r in rows if isinstance(r, dict) and
                             (str(r.get("id", "")).casefold() == posting or
                              (safe_url(r.get("jobUrl")) and
                               safe_url(r["jobUrl"]).path.rstrip("/").split("/")[-1].casefold() == posting))]
                if len(exact) != 1:
                    counts["rejections"]["unverified"] += 1
                    holds += 1
                    continue
                actual = exact[0]
                real_employer = employer or plain(actual.get("company_name"))
                if not real_employer or len(real_employer) > 140:
                    counts["rejections"]["unverified"] += 1
                    holds += 1
                    continue
                stats["referral_feeds_verified"] += 1
                lead, why = normalize(kind, slug, real_employer, actual, now)
                if not lead:
                    holds += int(why == "unverified")
                    counts["rejections"][why] += 1
                    continue
                m = lead["data"]
                if (lead["target_id"].casefold() in docs
                        or link_key(m["url"]) in links or (text_key(m["company"]), lead["job_id"]) in provider_ids):
                    stats["duplicates"] += 1
                    counts["duplicates"] += 1
                    continue
                stats[f'{lead["match"]}_matches'] += 1
                counts["matched"] += 1
                candidates.append((kind, slug, lead, diagnostic))

        def checked(item):
            kind, slug, lead, diagnostic = item
            try:
                return _valid_apply(kind, slug, lead, diagnostic.read(get_json), diagnostic.read(get_html))
            except (OSError, ValueError, TypeError, KeyError):
                return False

        queued = candidates[:MAX_MUTATIONS]
        holds += len(candidates) - len(queued)
        for _, _, _, diagnostic in candidates[MAX_MUTATIONS:]:
            diagnostic.value["deferred"] += 1
        for (_, _, lead, diagnostic), is_open in zip(queued, pool.map(checked, queued)):
            counts = diagnostic.value
            if not is_open:
                holds += 1
                stats["application_checks_failed"] += 1
                counts["applicationFailures"] += 1
                continue
            m = lead["data"]
            key = lead["target_id"].casefold()
            link = link_key(m["url"])
            external = (text_key(m["company"]), lead["job_id"])
            if key in docs or link in links or external in provider_ids:
                stats["duplicates"] += 1
                counts["duplicates"] += 1
                continue
            docs.add(key)
            if link:
                links.add(link)
            provider_ids.add(external)
            stats["applications_verified"] += 1
            counts["planned"] += 1
            mutation_sources[lead["target_id"]] = diagnostic.value["sourceId"]
            mutations.append({"collection": "openings", "id": lead["target_id"],
                              "data": lead["data"], "create": True})

    stats["official_sources_verified"] = 0
    if "https://physics-h.tau.ac.il/positions" in config["careerPages"]:
        from tau_jobs import discover as discover_tau
        diagnostic = diagnostics["https://physics-h.tau.ac.il/positions"]
        counts = diagnostic.value
        report = discover_tau(now, get_html=diagnostic.read(get_html))
        diagnostic.finish(report["stats"]["listing_verified"] == 1)
        counts["postings"] = report["stats"].get("eligible_rows", len(report["leads"]))
        counts["matched"] = len(report["leads"])
        counts["rejections"]["unverified"] += report["stats"]["holds"]
        stats["official_sources_verified"] = int(report["stats"]["listing_verified"] == 1)
        if report["complete"]:
            stats["manual_sources_uncovered"] -= 1
        else:
            stats["public_errors"] += 1
        holds += report["stats"]["holds"]
        for lead in report["leads"]:
            identity = link_key(lead["url"])
            if not identity or identity[0] != "tau" or identity != link_key(lead["detailUrl"]):
                holds += 1
                counts["rejections"]["unverified"] += 1
                continue
            target = "tau-" + identity[1] + "-" + identity[2]
            external = (text_key(lead["company"]), identity[1])
            if (target in docs or "tau-" + identity[1] in docs or identity in links
                    or external in provider_ids):
                stats["duplicates"] += 1
                counts["duplicates"] += 1
                continue
            if len(mutations) >= MAX_MUTATIONS:
                counts["deferred"] += 1
                holds += 1
                continue
            data = {k: lead[k] for k in ("company", "role", "location", "url", "source", "track", "cv")}
            data.update(addedAt=now.isoformat().replace("+00:00", "Z"),
                        fit="חפיפה בכישורי פיתוח, תמיכה טכנית או תפעול מערכות לפי תיאור המשרה.",
                        gap="יש להשוות את דרישות הסף ותנאי ההעסקה לניסיון הזמין בקורות החיים.")
            docs.add(target)
            links.add(identity)
            provider_ids.add(external)
            stats["applications_verified"] += 1
            counts["planned"] += 1
            mutation_sources[target] = diagnostic.value["sourceId"]
            mutations.append({"collection": "openings", "id": target, "data": data, "create": True})
    return {"mutations": mutations, "holds": holds, "stats": stats,
            "sources": [d.export() for d in diagnostics.values()], "mutationSources": mutation_sources,
            "complete": bool(entries or stats["official_sources_verified"]) and not stats["feed_errors"]
                        and not stats["public_errors"] and not holds}
