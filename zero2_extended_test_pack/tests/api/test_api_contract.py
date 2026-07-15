import pytest


@pytest.mark.contract
def test_login_and_me_contract(admin_client, monitor_client, viewer_client):
    for client, expected_role in [
        (admin_client, "ADMIN"),
        (monitor_client, "NCC_MONITOR"),
        (viewer_client, "READ_ONLY"),
    ]:
        response = client.get("/api/auth/me")
        assert response.status_code == 200, response.text
        body = response.json()
        assert "user" in body
        assert body["user"]["email"] == client.email
        assert body["user"]["role"] == expected_role


@pytest.mark.contract
def test_dashboard_summary_contract(admin_client):
    response = admin_client.get("/api/dashboard/summary")
    assert response.status_code == 200, response.text
    body = response.json()

    for key in ["totalSubjects", "complete", "pending", "missing", "overdue", "notApplicable"]:
        assert key in body
        assert isinstance(body[key], int)
        assert body[key] >= 0

    assert "lastSyncAt" in body


@pytest.mark.contract
def test_subject_table_contract(admin_client, imported_subject):
    response = admin_client.get("/api/subjects?page=1&pageSize=10&showHidden=true")
    assert response.status_code == 200, response.text
    body = response.json()

    assert "data" in body
    assert "pagination" in body
    assert isinstance(body["data"], list)
    assert body["pagination"]["page"] == 1
    assert body["pagination"]["pageSize"] == 10

    if body["data"]:
        subject = body["data"][0]
        expected_keys = {
            "id",
            "subjectNumber",
            "site",
            "registrationDate",
            "overallStatus",
            "trafficLight",
            "missingCount",
            "pendingCount",
            "completeCount",
            "overdueCount",
            "isHidden",
        }
        assert expected_keys.issubset(subject.keys())


@pytest.mark.contract
def test_subject_detail_contract(admin_client, imported_subject):
    subject_id = imported_subject["id"]
    response = admin_client.get(f"/api/subjects/{subject_id}")
    assert response.status_code == 200, response.text
    body = response.json()

    # Backend currently returns either a flat subject object or
    # { "subject": {...}, "fields": [...] }. Accept both shapes but
    # still enforce the stable subject/detail contract.
    subject = body.get("subject", body)

    assert subject["id"] == subject_id
    assert "subjectNumber" in subject
    assert "site" in subject
    assert "fields" in body or "monitoringValues" in body or "values" in body


@pytest.mark.contract
def test_analytics_and_export_contract(admin_client):
    for path in ["/api/analytics/summary", "/api/analytics/by-site", "/api/analytics/by-status"]:
        response = admin_client.get(path)
        assert response.status_code == 200, response.text

    response = admin_client.get("/api/export/subjects?page=1&pageSize=25")
    assert response.status_code == 200, response.text
    assert "subject" in response.text.lower() or "Subject" in response.text
