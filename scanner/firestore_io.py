"""Narrow Firestore data plane for the owner-managed tracker; no delete or rules API."""
from datetime import datetime, timezone
import json
import re
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

PROJECT = "netanel-job-tracker"
ROOT = f"projects/{PROJECT}/databases/(default)/documents/boards/career"
DOCUMENTS = "https://firestore.googleapis.com/v1/"
COMMIT = DOCUMENTS + f"projects/{PROJECT}/databases/(default)/documents:commit"
MD = "http://metadata.google.internal/computeMetadata/v1/"
COLLECTIONS = ("openings", "applications", "statuses")


class Refused(Exception):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


OPENER = build_opener(NoRedirect())


def fetch(url, *, headers, body=None):
    h = dict(headers)
    if body is not None:
        h["Content-Type"] = "application/json"
    req = Request(url, data=None if body is None else json.dumps(body).encode(), headers=h)
    with OPENER.open(req, timeout=18) as res:
        data = res.read(8_000_001)
    if len(data) > 8_000_000:
        raise Refused("Response too large")
    return data


def identity_token(expected):
    if not re.fullmatch(r"tracker-cutover(?:-[a-z0-9]+)?@netanel-job-tracker\.iam\.gserviceaccount\.com", expected or ""):
        raise Refused("Missing runtime identity")
    headers = {"Metadata-Flavor": "Google"}
    who = fetch(MD + "instance/service-accounts/default/email", headers=headers).decode().strip()
    proj = fetch(MD + "project/project-id", headers=headers).decode().strip()
    if who != expected or proj != PROJECT:
        raise Refused("Unexpected runtime identity")
    token = json.loads(fetch(MD + "instance/service-accounts/default/token", headers=headers))
    if not isinstance(token.get("access_token"), str) or token.get("token_type", "").lower() != "bearer":
        raise Refused("Invalid runtime authorization")
    return token["access_token"]


def stamp(value):
    x = value.isoformat(timespec="milliseconds")
    if not x.endswith("+00:00"):
        raise Refused("UTC timestamp required")
    return x.removesuffix("+00:00") + "Z"


def version(s):
    if not isinstance(s, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z", s):
        raise Refused("Invalid document version")
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def encode(value):
    if value is None:
        return {"nullValue": None}
    if type(value) is bool:
        return {"booleanValue": value}
    if isinstance(value, int):
        return {"integerValue": str(value)}
    if isinstance(value, str):
        return {"stringValue": value}
    if isinstance(value, list):
        return {"arrayValue": {"values": [encode(x) for x in value]}}
    if isinstance(value, dict):
        return {"mapValue": {"fields": {k: encode(v) for k, v in value.items()}}}
    raise Refused("Invalid field value")


def decode(raw):
    if "arrayValue" in raw:
        return [decode(x) for x in raw["arrayValue"].get("values", [])]
    if "mapValue" in raw:
        return {k: decode(v) for k, v in raw["mapValue"].get("fields", {}).items()}
    if "integerValue" in raw:
        return int(raw["integerValue"])
    if "nullValue" in raw:
        return None
    for key in ("stringValue", "booleanValue", "timestampValue", "doubleValue"):
        if key in raw:
            return raw[key]
    return None


def snapshot_doc(obj):
    name = obj["name"]
    return {"id": name.rsplit("/", 1)[-1], "updateTime": obj["updateTime"],
            "value": {k: decode(v) for k, v in obj.get("fields", {}).items()}}


def validate(lane, item):
    col, data = item.get("collection"), item.get("data")
    ref = item.get("id", "")
    if (lane != "jobs" or col not in {"openings", "jobScanReports"}
            or not isinstance(data, dict) or item.get("create") is not True
            or "updateTime" in item or not isinstance(ref, str)
            or not re.fullmatch(r"[a-zA-Z0-9:_-]{1,100}", ref)):
        raise Refused("Only new openings and scan reports can be created")
    keys = set(data)
    if col == "openings":
        if (keys != {"company", "role", "location", "url", "source", "addedAt", "cv", "track", "fit", "gap"}
                or not all(isinstance(v, str) and v.strip() for v in data.values())
                or data["track"] not in {"tech", "general"}
                or data["cv"] not in {"engineering", "technical", "general"}
                or not valid_https(data["url"])):
            raise Refused("Invalid opening create")
        version(data["addedAt"])
    else:
        counts = {"jobsAdded", "feedsChecked", "feedsTotal", "errors", "uncovered"}
        if (keys != counts | {"jobsScanAt"}
                or not all(type(data[k]) is int and data[k] >= 0 for k in counts)
                or data["feedsChecked"] > data["feedsTotal"]):
            raise Refused("Invalid job scan report")
        version(data["jobsScanAt"])
    name = f"{ROOT}/{col}/{ref}"
    return name, {"update": {"name": name, "fields": {k: encode(v) for k, v in data.items()}},
                  "currentDocument": {"exists": False}}


def valid_https(x):
    from urllib.parse import urlsplit
    if not isinstance(x, str):
        return False
    try:
        u = urlsplit(x)
        return u.scheme == "https" and bool(u.hostname) and not u.username and not u.password and not any(
            i.isspace() or i == "\\" for i in x)
    except ValueError:
        return False


class Board:
    def __init__(self, token, *, request=fetch):
        self.headers = {"Authorization": "Bearer " + token}
        self.request = request

    def get(self, name):
        return snapshot_doc(json.loads(self.request(DOCUMENTS + name, headers=self.headers)))

    def snapshot(self, collections=COLLECTIONS):
        if not set(collections) <= set(COLLECTIONS):
            raise Refused("Unexpected snapshot collection")
        board = {"meta": self.get(ROOT)}
        if board["meta"]["value"].get("schemaVersion") != 2:
            raise Refused("Unexpected board schema")
        for col in collections:
            board[col] = []
            flag = None
            seen = set()
            while True:
                opts = {"pageSize": "100"}
                if flag:
                    opts["pageToken"] = flag
                r = json.loads(self.request(DOCUMENTS + ROOT + "/" + col + "?" + urlencode(opts),
                                            headers=self.headers))
                board[col].extend(snapshot_doc(d) for d in r.get("documents", []))
                flag = r.get("nextPageToken")
                if not flag:
                    break
                if flag in seen or len(seen) >= 30:
                    raise Refused("Incomplete board paging")
                seen.add(flag)
        return board

    def commit(self, lane, batch):
        if not 1 <= len(batch) <= 75:
            raise Refused("Invalid batch count")
        writes = [validate(lane, m) for m in batch]
        if len({n for n, _ in writes}) != len(writes):
            raise Refused("Duplicate mutation")
        self.request(COMMIT, headers=self.headers, body={"writes": [w for _, w in writes]})
        for (name, _), original in zip(writes, batch):
            actual = self.get(name)["value"]
            if not all(actual.get(k) == v for k, v in original["data"].items()):
                raise Refused("Read-back did not confirm mutation")
        return len(batch)
