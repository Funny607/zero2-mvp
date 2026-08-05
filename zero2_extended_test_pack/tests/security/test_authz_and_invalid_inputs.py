import pytest
import requests


@pytest.mark.security
def test_protected_endpoints_reject_missing_or_bad_token(base_url):
    protected = [
        "/api/auth/me",
        "/api/subjects?page=1&pageSize=1",
        "/api/dashboard/summary",
        "/api/import/batches",
        "/api/v1/sync/clinical-one/status",
    ]

    for path in protected:
        response = requests.get(f"{base_url}{path}", timeout=30)
        assert response.status_code in (401, 403), f"{path}: {response.status_code} {response.text}"

        response = requests.get(
            f"{base_url}{path}",
            headers={"Authorization": "Bearer bad.token.value"},
            timeout=30,
        )
        assert response.status_code in (401, 403), f"{path}: {response.status_code} {response.text}"


@pytest.mark.security
def test_viewer_cannot_perform_write_operations(viewer_client, imported_subject, make_csv, run_id):
    subject_id = imported_subject["id"]

    response = viewer_client.patch(
        f"/api/subjects/{subject_id}/manual-fields",
        json={"fields": [{"key": "nsc", "value": "NO"}], "reason": "viewer should not write"},
    )
    assert response.status_code in (401, 403), response.text

    response = viewer_client.get("/api/import/batches")
    assert response.status_code in (401, 403), response.text

    response = viewer_client.post(
        "/api/v1/sync/clinical-one/runs",
        json={"execution": "INCREMENTAL"},
    )
    assert response.status_code in (401, 403), response.text

    csv_path = make_csv(f"VIEWER-IMPORT-{run_id}", rows=1)
    with csv_path.open("rb") as f:
        response = viewer_client.post(
            "/api/import/baseline",
            files={"file": (csv_path.name, f, "text/csv")},
            timeout=60,
        )
    assert response.status_code in (401, 403), response.text


@pytest.mark.security
def test_monitor_cannot_admin_only_import(monitor_client, make_csv, run_id):
    history = monitor_client.get("/api/import/batches")
    assert history.status_code in (401, 403), history.text

    csv_path = make_csv(f"MONITOR-IMPORT-{run_id}", rows=1)
    with csv_path.open("rb") as f:
        response = monitor_client.post(
            "/api/import/baseline",
            files={"file": (csv_path.name, f, "text/csv")},
            timeout=60,
        )
    assert response.status_code in (401, 403), response.text


@pytest.mark.security
def test_invalid_query_and_path_inputs_do_not_return_5xx(admin_client):
    query_paths = [
        "/api/subjects?page=0&pageSize=10",
        "/api/subjects?page=-1&pageSize=10",
        "/api/subjects?page=abc&pageSize=10",
        "/api/subjects?page=1&pageSize=100000",
        "/api/subjects?page=1&pageSize=10&search=' OR '1'='1",
        "/api/subjects?page=1&pageSize=10&search=<script>alert(1)</script>",
        "/api/subjects?page=1&pageSize=10&sort=subjectNumber;DROP TABLE users:asc",
        "/api/subjects/not-a-uuid",
        "/api/subjects/%2e%2e%2fetc%2fpasswd",
    ]

    for path in query_paths:
        response = admin_client.get(path)
        assert response.status_code < 500, f"{path}: {response.status_code} {response.text}"


@pytest.mark.security
def test_invalid_payloads_do_not_return_5xx(admin_client, imported_subject):
    subject_id = imported_subject["id"]
    payloads = [
        {},
        {"fields": "not-array", "reason": "bad"},
        {"fields": [{"key": "unknown_field", "value": "x"}], "reason": "bad"},
        {"fields": [{"key": "nsc", "value": "<script>alert(1)</script>"}], "reason": "xss-like"},
        {"fields": [{"key": "nsc", "value": "x" * 50000}], "reason": "huge"},
    ]

    for body in payloads:
        response = admin_client.patch(f"/api/subjects/{subject_id}/manual-fields", json=body)
        assert response.status_code < 500, response.text

    override_payloads = [
        {},
        {"fieldKey": "unknown", "value": "x", "reason": "unknown"},
        {"fieldKey": "central_review_due_date", "value": "not-a-date", "reason": "bad date"},
        {"fieldKey": "central_review_due_date", "value": "x" * 10000, "reason": "huge"},
    ]

    for body in override_payloads:
        response = admin_client.post(f"/api/subjects/{subject_id}/field-overrides", json=body)
        assert response.status_code < 500, response.text
