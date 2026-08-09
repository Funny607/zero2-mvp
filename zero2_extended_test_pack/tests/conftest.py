from __future__ import annotations

import csv
import hashlib
import os
import random
import string
import time
from pathlib import Path
from typing import Any, Dict, Optional

import pytest
import requests


@pytest.hookimpl(trylast=True)
def pytest_collection_modifyitems(items):
    """Keep quota-exhausting stress checks from contaminating later API tests.

    The application intentionally owns one bounded, in-memory write bucket per
    authenticated actor. A stress check that sends 100 mutations may therefore
    leave fewer than the requests needed by ordinary functional fixtures. The
    stress check still runs against the real limiter, but only after every test
    that requires a successful setup write has completed.
    """
    ordinary = []
    rate_limit_exhausting = []
    for item in items:
        target = (
            rate_limit_exhausting
            if item.get_closest_marker("rate_limit_exhausting")
            else ordinary
        )
        target.append(item)
    items[:] = ordinary + rate_limit_exhausting


def pytest_addoption(parser):
    parser.addoption("--base-url", action="store", default=os.getenv("ZERO2_BASE_URL", "http://localhost:3000"))
    parser.addoption("--admin-email", action="store", default=os.getenv("ZERO2_ADMIN_EMAIL", "admin@zero2.local"))
    parser.addoption("--admin-password", action="store", default=os.getenv("ZERO2_ADMIN_PASSWORD", "Password123!"))
    parser.addoption("--monitor-email", action="store", default=os.getenv("ZERO2_MONITOR_EMAIL", "monitor@zero2.local"))
    parser.addoption("--monitor-password", action="store", default=os.getenv("ZERO2_MONITOR_PASSWORD", "Password123!"))
    parser.addoption("--viewer-email", action="store", default=os.getenv("ZERO2_VIEWER_EMAIL", "viewer@zero2.local"))
    parser.addoption("--viewer-password", action="store", default=os.getenv("ZERO2_VIEWER_PASSWORD", "Password123!"))


@pytest.fixture(scope="session")
def base_url(pytestconfig) -> str:
    return pytestconfig.getoption("--base-url").rstrip("/")


class Zero2Client:
    def __init__(self, base_url: str, email: str, password: str):
        self.base_url = base_url.rstrip("/")
        self.email = email
        self.password = password
        self.session = requests.Session()
        self.token: Optional[str] = None

    def url(self, path: str) -> str:
        return f"{self.base_url}{path}"

    def login(self) -> str:
        response = self.session.post(
            self.url("/api/auth/login"),
            json={"email": self.email, "password": self.password},
            timeout=30,
        )
        assert response.status_code in (200, 201), response.text
        self.token = response.json()["accessToken"]
        return self.token

    def headers(self) -> Dict[str, str]:
        if not self.token:
            self.login()
        return {"Authorization": f"Bearer {self.token}"}

    def get(self, path: str, **kwargs):
        kwargs.setdefault("timeout", 60)
        return self.session.get(self.url(path), headers=self.headers(), **kwargs)

    def post(self, path: str, **kwargs):
        kwargs.setdefault("timeout", 60)
        return self.session.post(self.url(path), headers=self.headers(), **kwargs)

    def patch(self, path: str, **kwargs):
        kwargs.setdefault("timeout", 60)
        return self.session.patch(self.url(path), headers=self.headers(), **kwargs)

    def delete(self, path: str, **kwargs):
        kwargs.setdefault("timeout", 60)
        return self.session.delete(self.url(path), headers=self.headers(), **kwargs)


@pytest.fixture(scope="session")
def admin_client(pytestconfig, base_url) -> Zero2Client:
    client = Zero2Client(
        base_url,
        pytestconfig.getoption("--admin-email"),
        pytestconfig.getoption("--admin-password"),
    )
    client.login()
    return client


@pytest.fixture(scope="session")
def monitor_client(pytestconfig, base_url) -> Zero2Client:
    client = Zero2Client(
        base_url,
        pytestconfig.getoption("--monitor-email"),
        pytestconfig.getoption("--monitor-password"),
    )
    client.login()
    return client


@pytest.fixture(scope="session")
def viewer_client(pytestconfig, base_url) -> Zero2Client:
    client = Zero2Client(
        base_url,
        pytestconfig.getoption("--viewer-email"),
        pytestconfig.getoption("--viewer-password"),
    )
    client.login()
    return client


@pytest.fixture(scope="session")
def run_id() -> str:
    return time.strftime("%Y%m%d%H%M%S") + "-" + "".join(random.choice(string.ascii_lowercase) for _ in range(5))


@pytest.fixture()
def make_csv(tmp_path):
    def _make_csv(prefix: str, rows: int = 3, dirty: bool = False) -> Path:
        path = tmp_path / f"{prefix}.csv"
        with path.open("w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=["subjectNumber", "site", "registrationDate", "NSC", "NCC Comments"])
            writer.writeheader()
            for i in range(rows):
                writer.writerow(
                    {
                        "subjectNumber": f"{prefix}-{i:03d}",
                        "site": "PYTEST",
                        "registrationDate": "2026-06-24",
                        "NSC": "QA",
                        "NCC Comments": f"pytest generated row {i}",
                    }
                )
            if dirty:
                writer.writerow(
                    {
                        "subjectNumber": "",
                        "site": "PYTEST",
                        "registrationDate": "not-a-date",
                        "NSC": "BAD",
                        "NCC Comments": "invalid row",
                    }
                )
        return path

    return _make_csv


def upload_csv(
    client: Zero2Client,
    csv_path: Path,
    *,
    wait_for_completion: bool = True,
    timeout: int = 120,
):
    with csv_path.open("rb") as f:
        response = client.post(
            "/api/import/baseline",
            files={"file": (csv_path.name, f, "text/csv")},
            timeout=timeout,
        )
    # Sprint 2 always queues imports. Tests that need a completed batch poll
    # client-side; work never runs inside the API request process.
    if wait_for_completion and response.status_code == 202:
        batch_id = response.json().get("id")
        deadline = time.monotonic() + timeout
        while batch_id and time.monotonic() < deadline:
            poll = client.get(f"/api/import/batches/{batch_id}", timeout=30)
            if poll.status_code != 200:
                return poll
            if poll.json().get("status") in ("SUCCESS", "PARTIAL_SUCCESS", "FAILED"):
                return poll
            time.sleep(1)
        pytest.fail(f"Import batch {batch_id} did not finish within {timeout}s")
    return response


def ensure_subject(client: Zero2Client, make_csv, subject_scope: str) -> Dict[str, Any]:
    prefix = f"PYTEST-{subject_scope}"
    csv_path = make_csv(prefix, rows=1)
    response = upload_csv(client, csv_path)
    assert response.status_code in (200, 201), response.text

    response = client.get(f"/api/subjects?page=1&pageSize=5&search={prefix}-000&showHidden=true")
    assert response.status_code == 200, response.text
    data = response.json().get("data", [])
    assert data, f"No subject found for prefix {prefix}"
    return data[0]


@pytest.fixture()
def imported_subject(admin_client, make_csv, run_id, request):
    # Tests intentionally preserve the developer database. Give every test its
    # own subject so write/concurrency cases cannot contaminate later cases or
    # make a broad first-page assertion depend on collection order.
    test_key = hashlib.sha256(request.node.nodeid.encode("utf-8")).hexdigest()[:8]
    return ensure_subject(admin_client, make_csv, f"{run_id}-{test_key}")
