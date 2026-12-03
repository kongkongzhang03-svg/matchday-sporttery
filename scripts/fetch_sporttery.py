"""Fetch public Sporttery data; never fabricate missing records or replace good data on failure."""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

CST = timezone(timedelta(hours=8))
ROOT = Path(__file__).resolve().parents[1]
SOURCE = "https://www.sporttery.cn/"
API = "https://webapi.sporttery.cn/gateway/"
LIST_URL = API + "jc/football/getMatchListV1.qry?" + urlencode({"clientCode": "3001", "isFix": "0", "poolCode": "hhad"})
RESULT_BASE = API + "uniform/football/getUniformMatchResultV1.qry"
HISTORY_DAYS = 30
MAX_SNAPSHOTS = 144  # Last 24 hours at the intended 10-minute cadence, per match.


class SourceError(Exception):
    pass


def iso_now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def text(value):
    return str(value).strip() if value is not None else ""


def first(row, *keys):
    for key in keys:
        if row.get(key) not in (None, ""):
            return row[key]
    return None


def odds(values):
    try:
        numbers = [float(values.get(k)) for k in ("h", "d", "a")]
        return numbers if all(math.isfinite(n) and 1 < n < 10000 for n in numbers) else None
    except (ValueError, TypeError, AttributeError):
        return None


def implied_probability(prices):
    if not prices:
        return None
    weights = [1 / p for p in prices]
    rounded = [round(w / sum(weights) * 100, 1) for w in weights]
    rounded[rounded.index(max(rounded))] = round(max(rounded) + 100 - sum(rounded), 1)
    return rounded


def kickoff(row):
    date = text(first(row, "matchDate", "matchDateStr"))
    clock = text(row.get("matchTime"))
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
        raise SourceError("Missing or invalid match date")
    if not re.fullmatch(r"\d{2}:\d{2}(:\d{2})?", clock):
        raise SourceError("Missing or invalid match time")
    try:
        return datetime.fromisoformat(date + "T" + clock).replace(tzinfo=CST).isoformat()
    except ValueError as exc:
        raise SourceError("Invalid kickoff timestamp") from exc


def base_match(row, observed_at):
    if not isinstance(row, dict):
        raise SourceError("Match row is not an object")
    identifier = text(row.get("matchId"))
    home = text(first(row, "homeTeamAllName", "allHomeTeam", "homeTeamAbbName", "homeTeam"))
    away = text(first(row, "awayTeamAllName", "allAwayTeam", "awayTeamAbbName", "awayTeam"))
    if not identifier.isdigit() or not home or not away:
        raise SourceError("Match identity or team names missing; schema may have changed")
    return {
        "id": identifier,
        "number": text(first(row, "matchNumStr", "matchNum")),
        "league": text(first(row, "leagueAbbName", "leagueAllName", "leagueName", "league")) or "未提供赛事名称",
        "home": {"id": text(row.get("homeTeamId")), "name": home},
        "away": {"id": text(row.get("awayTeamId")), "name": away},
        "kickoff": kickoff(row),
        "source": SOURCE,
        "observedAt": observed_at,
    }


def envelope(payload, key):
    if not isinstance(payload, dict) or payload.get("success") is not True:
        raise SourceError("Official API did not report success")
    value = payload.get("value")
    if not isinstance(value, dict) or not isinstance(value.get(key), list):
        raise SourceError("Official response structure changed: " + key)
    return value[key]


def parse_list(payload, observed_at):
    groups = envelope(payload, "matchInfoList")
    parsed = []
    seen = set()
    for group in groups:
        if not isinstance(group, dict) or not isinstance(group.get("subMatchList"), list):
            raise SourceError("Invalid matchInfoList group")
        for row in group["subMatchList"]:
            match = base_match(row, observed_at)
            if match["id"] in seen:
                raise SourceError("Duplicate match IDs in official response")
            seen.add(match["id"])
            prices = odds(row.get("had"))  # Never substitute the handicap HHAD market.
            match.update({
                "odds": prices,
                "oddsSourceUpdatedAt": source_updated_at(row.get("had")),
                "probability": implied_probability(prices),
                "status": "scheduled",  # Scheduled fixture is not evidence of live play.
                "rawStatus": text(row.get("matchStatus")),
                "score": None,
                "statistics": None,
                "inCurrentList": True,
                "listObservedAt": observed_at,
            })
            parsed.append(match)
    return parsed


def source_updated_at(market):
    if not isinstance(market, dict):
        return None
    date, clock = text(market.get("updateDate")), text(market.get("updateTime"))
    try:
        return datetime.fromisoformat(date + "T" + clock).replace(tzinfo=CST).isoformat() if date and clock else None
    except ValueError:
        return None


def parse_score(value):
    match = re.fullmatch(r"\s*(\d{1,2})\s*[:：-]\s*(\d{1,2})\s*", text(value))
    return [int(match[1]), int(match[2])] if match else None


def parse_results(payload, observed_at):
    rows = envelope(payload, "matchResult")
    parsed = []
    for row in rows:
        match = base_match(row, observed_at)
        score = parse_score(row.get("sectionsNo999"))
        status = text(row.get("matchResultStatus"))
        cancelled = "取消" in text(row.get("sectionsNo999"))
        # Only a confirmed result flag plus a numeric full-time score can settle points.
        state = "cancelled" if cancelled else "finished" if status == "2" and score is not None else "unconfirmed"
        prices = odds(row)
        match.update({
            "odds": prices,
            "probability": implied_probability(prices),
            "status": state,
            "rawStatus": status,
            "score": score if state == "finished" else None,
            "halfTimeScore": parse_score(row.get("sectionsNo1")),
            "resultObservedAt": observed_at,
            "statistics": None,
            "inCurrentList": False,
        })
        parsed.append(match)
    return parsed


def fetch_json(url):
    for attempt in range(2):
        try:
            request = Request(url, headers={
                "User-Agent": "MatchdaySporttery/1.0 (public schedule dashboard; 10 minute polling)",
                "Accept": "application/json",
                "Referer": SOURCE,
            })
            with urlopen(request, timeout=18) as response:
                raw = response.read(5_000_001)
                if len(raw) > 5_000_000:
                    raise SourceError("Source payload exceeds 5 MB")
                content_type = response.headers.get("Content-Type", "")
                if "html" in content_type.lower() or raw.lstrip().startswith(b"<"):
                    raise SourceError("Source returned HTML/access protection instead of JSON")
                return json.loads(raw.decode("utf-8-sig"))
        except HTTPError as exc:
            # Do not retry or bypass access-control/anti-bot responses.
            if exc.code not in (500, 502, 503, 504) or attempt:
                raise SourceError(f"Official source HTTP {exc.code}") from exc
        except (URLError, TimeoutError, OSError) as exc:
            if attempt:
                raise SourceError("Official source network request failed: " + type(exc).__name__) from exc
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise SourceError("Official source returned invalid JSON") from exc
        time.sleep(3)
    raise SourceError("Official source unavailable")


def read_json(path, default):
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def atomic_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    os.replace(temporary, path)


def merge_matches(old, listed, results, now, list_ok):
    merged = {m["id"]: dict(m) for m in old if datetime.fromisoformat(m["kickoff"]) >= now - timedelta(days=HISTORY_DAYS)}
    if list_ok:
        for match in merged.values():
            match["inCurrentList"] = False
    for match in listed:
        previous = merged.get(match["id"], {})
        combined = {**previous, **match}
        if previous.get("status") in ("finished", "cancelled"):
            for key in ("status", "score", "resultObservedAt", "halfTimeScore"):
                if key in previous:
                    combined[key] = previous[key]
        history = previous.get("oddsHistory", [])
        if match.get("odds"):
            history = history + [{"at": match["listObservedAt"], "odds": match["odds"]}]
        combined["oddsHistory"] = history[-MAX_SNAPSHOTS:]
        merged[match["id"]] = combined
    for result in results:
        previous = merged.get(result["id"], {})
        combined = {**previous, **result}
        # Preserve the latest HAD snapshot; result odds may be absent.
        if not result.get("odds") and previous.get("odds"):
            combined["odds"] = previous["odds"]
            combined["probability"] = previous.get("probability")
        combined["oddsHistory"] = previous.get("oddsHistory", [])
        if result["status"] == "unconfirmed" and previous.get("status") in ("finished", "cancelled"):
            for key in ("status", "score", "resultObservedAt"):
                combined[key] = previous.get(key)
        merged[result["id"]] = combined
    return sorted(merged.values(), key=lambda m: (m["kickoff"], m["id"]))


def sync(output, fetcher=fetch_json, now=None):
    now = now or datetime.now(timezone.utc)
    at = now.isoformat(timespec="seconds")
    old = read_json(output / "matches.json", {"schemaVersion": 1, "matches": [], "lastSuccessAt": None})
    old_status = read_json(output / "sync.json", {"feeds": {}})
    today = now.astimezone(CST).date()
    start = today - timedelta(days=7)
    result_url = RESULT_BASE + "?" + urlencode({"clientCode": "3001", "matchBeginDate": str(start), "matchEndDate": str(today), "pageNo": 1, "pageSize": 100})
    feeds = {}
    datasets = {}
    for name, url, parser in (("fixtures", LIST_URL, parse_list), ("results", result_url, parse_results)):
        previous = old_status.get("feeds", {}).get(name, {})
        try:
            raw = fetcher(url)
            parsed = parser(raw, at)
            # A capped result page may omit games. Fetch declared pages with a hard bound.
            if name == "results":
                value = raw["value"]
                total = first(value, "total", "totalCount", "recordCount")
                if total is not None and int(total) > len(parsed):
                    page_count = math.ceil(int(total) / 100)
                    if page_count > 10:
                        raise SourceError("Result pagination exceeds safe request budget")
                    for page in range(2, page_count + 1):
                        page_url = result_url.replace("pageNo=1", "pageNo=" + str(page))
                        time.sleep(1)
                        parsed.extend(parser(fetcher(page_url), at))
                    if len({m["id"] for m in parsed}) < int(total):
                        raise SourceError("Results pagination incomplete")
            datasets[name] = parsed
            feeds[name] = {"status": "ok", "lastAttemptAt": at, "lastSuccessAt": at, "count": len(parsed), "url": url, "error": None}
        except (SourceError, ValueError, KeyError, TypeError) as exc:
            feeds[name] = {"status": "error", "lastAttemptAt": at, "lastSuccessAt": previous.get("lastSuccessAt"), "count": previous.get("count", 0), "url": url, "error": str(exc)[:200]}
    if datasets:
        merged = merge_matches(old.get("matches", []), datasets.get("fixtures", []), datasets.get("results", []), now, "fixtures" in datasets)
        dataset = {
            "schemaVersion": 1,
            "source": {"name": "中国竞彩网", "url": SOURCE},
            "lastSuccessAt": at,
            "coverage": {"resultWindowStart": str(start), "resultWindowEnd": str(today), "retentionDays": HISTORY_DAYS, "note": "仅包含竞彩发布并已抓取的比赛，不是球队完整比赛历史。"},
            "matches": merged,
        }
        atomic_json(output / "matches.json", dataset)
    status = {"schemaVersion": 1, "lastAttemptAt": at, "status": "ok" if len(datasets) == 2 else "partial" if datasets else "error", "expectedIntervalMinutes": 10, "staleAfterMinutes": 30, "feeds": feeds}
    atomic_json(output / "sync.json", status)
    print(json.dumps({"status": status["status"], "counts": {k: v["count"] for k, v in feeds.items()}, "errors": {k: v["error"] for k, v in feeds.items() if v["error"]}}, ensure_ascii=False))
    return 0 if status["status"] == "ok" else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=ROOT / "site" / "data")
    args = parser.parse_args()
    raise SystemExit(sync(args.output))
