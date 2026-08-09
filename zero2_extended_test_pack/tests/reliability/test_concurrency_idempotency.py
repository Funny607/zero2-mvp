from concurrent.futures import ThreadPoolExecutor, as_completed

import pytest

from zero2_extended_test_pack.tests.conftest import upload_csv


@pytest.mark.reliability
def test_repeated_same_sync_import_is_idempotent_or_controlled(admin_client, make_csv, run_id):
    prefix = f"IDEMP-{run_id}"
    csv_path = make_csv(prefix, rows=3)

    first = upload_csv(admin_client, csv_path)
    assert first.status_code in (200, 201), first.text
    first_body = first.json()
    assert first_body["failedRows"] == 0

    second = upload_csv(admin_client, csv_path)
    assert second.status_code in (200, 201), second.text
    second_body = second.json()
    assert second_body["failedRows"] == 0
    assert second_body["updatedRows"] >= 0

    table = admin_client.get(f"/api/subjects?page=1&pageSize=10&search={prefix}&showHidden=true")
    assert table.status_code == 200, table.text
    assert len(table.json()["data"]) == 3


@pytest.mark.reliability
@pytest.mark.rate_limit_exhausting
def test_concurrent_manual_nsc_updates_do_not_break_subject(admin_client, imported_subject):
    subject_id = imported_subject["id"]

    def update(i):
        return admin_client.patch(
            f"/api/subjects/{subject_id}/manual-fields",
            json={
                "fields": [{"key": "nsc", "value": f"CONC-{i:03d}"}],
                "reason": f"pytest concurrent update {i}",
            },
            timeout=60,
        )

    responses = []
    with ThreadPoolExecutor(max_workers=20) as pool:
        futures = [pool.submit(update, i) for i in range(100)]
        for future in as_completed(futures):
            responses.append(future.result())

    assert all(r.status_code < 500 for r in responses), [r.text for r in responses if r.status_code >= 500]
    assert sum(1 for r in responses if r.status_code == 200) >= 1

    detail = admin_client.get(f"/api/subjects/{subject_id}")
    assert detail.status_code == 200, detail.text


@pytest.mark.reliability
def test_concurrent_read_endpoints_do_not_return_5xx(admin_client):
    paths = [
        "/api/auth/me",
        "/api/dashboard/summary",
        "/api/subjects?page=1&pageSize=10",
        "/api/analytics/summary",
        "/api/analytics/by-site",
        "/api/analytics/by-status",
        "/api/v1/sync/clinical-one/status",
    ]

    def read(i):
        return admin_client.get(paths[i % len(paths)], timeout=60)

    responses = []
    with ThreadPoolExecutor(max_workers=50) as pool:
        futures = [pool.submit(read, i) for i in range(300)]
        for future in as_completed(futures):
            responses.append(future.result())

    assert all(r.status_code < 500 for r in responses), [r.text for r in responses if r.status_code >= 500]
    assert sum(1 for r in responses if r.status_code == 200) >= 250
