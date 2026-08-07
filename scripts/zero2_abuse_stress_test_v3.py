#!/usr/bin/env python3
r"""
ZERO2 stress / edge / invalid-call test.

This script is intentionally black-box: it only talks to the running HTTP API.
It creates test data through the retained CSV backup import endpoint.
"""
from __future__ import annotations

import argparse
import csv
import json
import random
import string
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Dict, Tuple

import requests


class TestFailure(RuntimeError):
    pass


def now_id() -> str:
    return time.strftime("%Y%m%d-%H%M%S")


def rand_suffix(n: int = 5) -> str:
    return "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(n))


def banner(title: str) -> None:
    print("\n" + "=" * 100)
    print(title)
    print("=" * 100)


def pretty(obj: Any) -> str:
    try:
        return json.dumps(obj, ensure_ascii=False, indent=2)
    except Exception:
        return str(obj)


def status_body(response: requests.Response) -> Tuple[int, str]:
    text = response.text or ""
    return response.status_code, text[:1000]


class Api:
    def __init__(self, base_url: str, timeout: int):
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.session = requests.Session()
        self.token = ""

    def url(self, path: str) -> str:
        return self.base_url + path

    def headers(self) -> Dict[str, str]:
        return {"Authorization": f"Bearer {self.token}"} if self.token else {}

    def request(self, method: str, path: str, **kwargs) -> Tuple[int, Any, str]:
        kwargs.setdefault("timeout", self.timeout)
        try:
            response = self.session.request(method, self.url(path), headers={**self.headers(), **kwargs.pop("headers", {})}, **kwargs)
            try:
                return response.status_code, response.json(), response.text
            except Exception:
                return response.status_code, response.text, response.text
        except Exception as exc:
            return 0, None, str(exc)

    def login(self, email: str = "admin@zero2.local", password: str = "Password123!") -> None:
        status, body, raw = self.request(
            "POST",
            "/api/auth/login",
            json={"email": email, "password": password},
            timeout=30,
        )
        if status not in (200, 201) or not isinstance(body, dict) or not body.get("accessToken"):
            raise TestFailure(f"login failed: status={status} body={raw[:500]}")
        self.token = body["accessToken"]


def make_valid_csv(path: Path, prefix: str, rows: int) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=["subjectNumber", "site", "registrationDate", "NSC", "NCC Comments"],
        )
        writer.writeheader()
        for i in range(rows):
            writer.writerow(
                {
                    "subjectNumber": f"{prefix}-{i:06d}",
                    "site": "LOAD",
                    "registrationDate": "2026-06-24",
                    "NSC": "QA",
                    "NCC Comments": f"stress generated row {i}",
                }
            )


def make_dirty_csv(path: Path, prefix: str) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=["subjectNumber", "site", "registrationDate", "NSC", "NCC Comments"],
        )
        writer.writeheader()
        writer.writerow({"subjectNumber": f"{prefix}-OK-001", "site": "DIRTY", "registrationDate": "2026-06-24", "NSC": "QA", "NCC Comments": "ok"})
        writer.writerow({"subjectNumber": "", "site": "DIRTY", "registrationDate": "not-a-date", "NSC": "BAD", "NCC Comments": "missing subject"})
        writer.writerow({"subjectNumber": f"{prefix}-OK-002", "site": "DIRTY", "registrationDate": "2026-06-24", "NSC": "<script>alert(1)</script>", "NCC Comments": "xss-like"})
        writer.writerow({"subjectNumber": f"{prefix}-OK-003", "site": "DIRTY", "registrationDate": "2026-06-24", "NSC": "SQL", "NCC Comments": "' OR '1'='1"})


def upload_csv(
    api: Api,
    path: Path,
    wait_for_completion: bool = True,
) -> Tuple[int, Any, str]:
    with path.open("rb") as f:
        status, body, raw = api.request(
            "POST",
            "/api/import/baseline",
            files={"file": (path.name, f, "text/csv")},
        )
    if wait_for_completion and status == 202 and isinstance(body, dict) and body.get("id"):
        batch_id = body["id"]
        deadline = time.monotonic() + api.timeout
        while time.monotonic() < deadline:
            status, body, raw = api.request("GET", f"/api/import/batches/{batch_id}")
            if status != 200:
                return status, body, raw
            if isinstance(body, dict) and body.get("status") in ("SUCCESS", "PARTIAL_SUCCESS", "FAILED"):
                return status, body, raw
            time.sleep(1)
        raise TestFailure(f"import batch {batch_id} did not finish within {api.timeout}s")
    return status, body, raw


def assert_no_severe(name: str, status: int, body: Any, raw: str) -> None:
    if status == 0 or status >= 500:
        raise TestFailure(f"{name} caused severe backend failure: status={status} body={raw[:500]}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://localhost:3000")
    parser.add_argument("--concurrency", type=int, default=25)
    parser.add_argument("--burst-requests", type=int, default=250)
    parser.add_argument("--import-rows", type=int, default=1000)
    parser.add_argument("--sync-workers", type=int, default=5)
    parser.add_argument("--timeout", type=int, default=180)
    args = parser.parse_args()

    run_id = now_id()
    out_dir = Path.cwd() / "stress-output"
    out_dir.mkdir(exist_ok=True)

    print("ZERO2 stress/edge/invalid-call test")
    print(f"Base URL:       {args.base_url}")
    print(f"Run ID:         {run_id}")
    print(f"Output dir:     {out_dir}")
    print(f"Concurrency:    {args.concurrency}")
    print(f"Burst requests: {args.burst_requests}")
    print(f"Import rows:    {args.import_rows}")
    print(f"Sync workers:   {args.sync_workers}")
    print("\nWARNING: This script writes test data and sends many requests.")
    print("Run it only against your local/dev backend.")

    api = Api(args.base_url, args.timeout)
    results = []

    try:
        banner("0. Backend readiness")
        api.login()
        print(f"[OK] Logged in. Token length = {len(api.token)}")
        for path in ["/api/auth/me", "/api/dashboard/summary", "/api/subjects?page=1&pageSize=1"]:
            status, body, raw = api.request("GET", path, timeout=30)
            assert_no_severe(path, status, body, raw)
            if status != 200:
                raise TestFailure(f"readiness endpoint failed: {path}: status={status} body={raw[:500]}")
        print("[OK] Backend readiness endpoints work")

        banner("1. Authentication negative tests")
        bad = requests.Session()
        neg_cases = [
            ("wrong_password", {"email": "admin@zero2.local", "password": "WrongPassword123!"}),
            ("missing_password", {"email": "admin@zero2.local"}),
            ("empty_body", {}),
        ]
        for name, payload in neg_cases:
            r = bad.post(f"{args.base_url.rstrip('/')}/api/auth/login", json=payload, timeout=30)
            if r.status_code < 400 or r.status_code >= 500:
                raise TestFailure(f"Auth negative case failed unexpectedly: {name}: {r.status_code} {r.text[:500]}")
        r = bad.get(f"{args.base_url.rstrip('/')}/api/auth/me", timeout=30)
        if r.status_code not in (401, 403):
            raise TestFailure(f"missing token should be rejected: {r.status_code} {r.text[:500]}")
        r = bad.get(f"{args.base_url.rstrip('/')}/api/auth/me", headers={"Authorization": "Bearer bad.token"}, timeout=30)
        if r.status_code not in (401, 403):
            raise TestFailure(f"bad token should be rejected: {r.status_code} {r.text[:500]}")
        print("[OK] Authentication negative tests return expected 4xx responses")

        banner("2. Import edge cases and large CSV")
        prefix = f"LOAD-{run_id}-{rand_suffix()}"
        large_csv = out_dir / f"zero2-load-valid-{run_id}.csv"
        dirty_csv = out_dir / f"zero2-load-dirty-{run_id}.csv"
        malformed_csv = out_dir / f"zero2-load-malformed-{run_id}.csv"
        text_file = out_dir / f"zero2-not-a-csv-{run_id}.txt"
        make_valid_csv(large_csv, prefix, args.import_rows)
        make_dirty_csv(dirty_csv, f"DIRTY-{run_id}")
        malformed_csv.write_text('subjectNumber,site,registrationDate\n"unterminated,row\n', encoding="utf-8")
        text_file.write_text("not a csv", encoding="utf-8")
        print(f"Large CSV:     {large_csv}")
        print(f"Dirty CSV:     {dirty_csv}")
        print(f"Malformed CSV: {malformed_csv}")
        print(f"Text file:     {text_file}")

        t0 = time.perf_counter()
        status, body, raw = upload_csv(api, large_csv)
        elapsed = time.perf_counter() - t0
        assert_no_severe("import_large_valid_csv", status, body, raw)
        if status not in (200, 201):
            raise TestFailure(f"large import failed: status={status} body={raw[:1000]}")
        print("Large import result:")
        print(pretty(body))
        print(f"[OK] Large valid CSV imported/safely processed: rows={args.import_rows}, elapsed={elapsed:.1f}s")

        status, body, raw = upload_csv(api, dirty_csv)
        assert_no_severe("dirty_csv", status, body, raw)
        print("Dirty import result:")
        print(pretty(body))
        print("[OK] Dirty CSV returned controlled response")

        status, body, raw = upload_csv(api, malformed_csv)
        if status >= 500 or status == 0:
            raise TestFailure(f"malformed CSV returned severe failure: status={status} body={raw[:500]}")
        print("Malformed import result:")
        print(pretty(body))
        print("[OK] Malformed CSV returned controlled response")

        with text_file.open("rb") as f:
            status, body, raw = api.request("POST", "/api/import/baseline", files={"file": (text_file.name, f, "text/plain")})
        if status >= 500 or status == 0:
            raise TestFailure(f"non-CSV returned severe failure: status={status} body={raw[:500]}")
        print("Non-CSV import result:")
        print(pretty(body))
        print("[OK] Non-CSV upload returned controlled response")

        status, body, raw = api.request("GET", f"/api/subjects?page=1&pageSize=1&search={prefix}&showHidden=true")
        assert_no_severe("select_subject", status, body, raw)
        data = body.get("data", []) if isinstance(body, dict) else []
        if not data:
            raise TestFailure(f"no imported subject found for {prefix}: {raw[:500]}")
        subject = data[0]
        subject_id = subject["id"]
        subject_number = subject["subjectNumber"]
        print(f"[OK] Selected subject for mutation tests: {subject_number} / {subject_id}")

        banner("3. Edge-case query parameters")
        edge_paths = [
            "/api/subjects?page=0&pageSize=10",
            "/api/subjects?page=-1&pageSize=10",
            "/api/subjects?page=abc&pageSize=10",
            "/api/subjects?page=1&pageSize=100000",
            "/api/subjects?page=1&pageSize=10&search=' OR '1'='1",
            "/api/subjects?page=1&pageSize=10&search=<script>alert(1)</script>",
            "/api/subjects/not-a-uuid",
        ]
        for path in edge_paths:
            status, body, raw = api.request("GET", path, timeout=60)
            assert_no_severe(path, status, body, raw)
        print("[OK] All edge query parameters returned controlled non-5xx responses")

        banner("4. Invalid payload and invalid resource tests")
        invalid_calls = [
            ("manual_empty", "PATCH", f"/api/subjects/{subject_id}/manual-fields", {}),
            ("manual_unknown", "PATCH", f"/api/subjects/{subject_id}/manual-fields", {"fields": [{"key": "unknown", "value": "x"}], "reason": "bad"}),
            ("manual_readonly", "PATCH", f"/api/subjects/{subject_id}/manual-fields", {"fields": [{"key": "ncc_comments", "value": "x"}], "reason": "bad"}),
            ("manual_xss", "PATCH", f"/api/subjects/{subject_id}/manual-fields", {"fields": [{"key": "nsc", "value": "<script>alert(1)</script>"}], "reason": "xss-like"}),
        ]
        for name, method, path, payload in invalid_calls:
            status, body, raw = api.request(method, path, json=payload, timeout=60)
            assert_no_severe(name, status, body, raw)
        print("[OK] Invalid payload/resource tests returned controlled non-5xx responses")

        retired_calls = [
            ("override_route", "POST", f"/api/subjects/{subject_id}/field-overrides", {"fieldKey": "central_review_due_date", "value": "2026-08-15", "reason": "route closure"}),
            ("hidden_route", "PATCH", f"/api/subjects/{subject_id}/hidden", {"isHidden": True, "reason": "route closure"}),
        ]
        for name, method, path, payload in retired_calls:
            status, body, raw = api.request(method, path, json=payload, timeout=60)
            if status != 404:
                raise TestFailure(f"{name} must remain absent, got {status}: {raw[:500]}")
        print("[OK] Retired override and hide routes are not exposed")

        banner("5. Burst read-heavy concurrency")
        read_paths = [
            "/api/auth/me",
            "/api/dashboard/summary",
            "/api/subjects?page=1&pageSize=10",
            "/api/analytics/summary",
            "/api/analytics/by-site",
            "/api/analytics/by-status",
            "/api/v1/sync/clinical-one/status",
        ]
        def do_read(i: int):
            return api.request("GET", read_paths[i % len(read_paths)], timeout=args.timeout)
        read_statuses = []
        t0 = time.perf_counter()
        with ThreadPoolExecutor(max_workers=args.concurrency) as pool:
            futures = [pool.submit(do_read, i) for i in range(args.burst_requests)]
            for fut in as_completed(futures):
                status, body, raw = fut.result()
                read_statuses.append(status)
                if status == 0 or status >= 500:
                    raise TestFailure(f"read burst severe failure: status={status} body={raw[:500]}")
        elapsed = time.perf_counter() - t0
        print(f"[OK] Read-heavy burst completed: total={len(read_statuses)}, 200={read_statuses.count(200)}, elapsed={elapsed:.2f}s")

        banner("6. Concurrent manual updates")
        def do_update(i: int):
            return api.request(
                "PATCH",
                f"/api/subjects/{subject_id}/manual-fields",
                json={"fields": [{"key": "nsc", "value": f"STRESS-{i:03d}"}], "reason": f"stress update {i}"},
                timeout=args.timeout,
            )
        update_count = max(1, args.burst_requests // 2)
        update_statuses = []
        with ThreadPoolExecutor(max_workers=args.concurrency) as pool:
            futures = [pool.submit(do_update, i) for i in range(update_count)]
            for fut in as_completed(futures):
                status, body, raw = fut.result()
                update_statuses.append(status)
                if status == 0 or status >= 500:
                    raise TestFailure(f"manual update severe failure: status={status} body={raw[:500]}")
        print(f"[OK] Concurrent manual updates completed: total={len(update_statuses)}, 200={update_statuses.count(200)}")

        banner("7. Concurrent read-only sync status")
        def do_sync(i: int):
            return api.request("GET", "/api/v1/sync/clinical-one/status", timeout=args.timeout)
        sync_statuses = []
        with ThreadPoolExecutor(max_workers=args.sync_workers) as pool:
            futures = [pool.submit(do_sync, i) for i in range(args.sync_workers)]
            for fut in as_completed(futures):
                status, body, raw = fut.result()
                sync_statuses.append(status)
                if status == 0 or status >= 500:
                    raise TestFailure(f"sync severe failure: status={status} body={raw[:500]}")
        print(f"[OK] Concurrent sync calls returned controlled responses: {dict((s, sync_statuses.count(s)) for s in sorted(set(sync_statuses)))}")

        banner("8. Export burst")
        export_count = max(1, args.burst_requests // 20)
        export_statuses = []
        with ThreadPoolExecutor(max_workers=min(args.concurrency, 25)) as pool:
            futures = [pool.submit(lambda: api.request("GET", "/api/export/subjects?page=1&pageSize=100", timeout=args.timeout)) for _ in range(export_count)]
            for fut in as_completed(futures):
                status, body, raw = fut.result()
                export_statuses.append(status)
                if status == 0 or status >= 500:
                    raise TestFailure(f"export severe failure: status={status} body={raw[:500]}")
        print(f"[OK] Export burst returned controlled responses: {dict((s, export_statuses.count(s)) for s in sorted(set(export_statuses)))}")

        banner("9. Final health check")
        for path in ["/api/auth/me", "/api/dashboard/summary", "/api/subjects?page=1&pageSize=5"]:
            status, body, raw = api.request("GET", path, timeout=60)
            assert_no_severe(f"final_{path}", status, body, raw)
            if status != 200:
                raise TestFailure(f"final health failed: {path}: {status} {raw[:500]}")
        print("[OK] Final health check passed")

        print("\nSTRESS / EDGE / INVALID-CALL TESTS PASSED")
        print("No severe 5xx/timeout failures detected.")
        return 0
    except TestFailure as exc:
        print(f"\nSTRESS TEST FAILED: {exc}")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
