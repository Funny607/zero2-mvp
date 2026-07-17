import pytest
import requests


@pytest.mark.contract
def test_public_health_contract(base_url):
    live = requests.get(f"{base_url}/api/health/live", timeout=30)
    assert live.status_code == 200, live.text
    assert live.json() == {"status": "ok"}

    ready = requests.get(f"{base_url}/api/health/ready", timeout=30)
    assert ready.status_code == 200, ready.text
    assert ready.json() == {"status": "ready", "database": "reachable"}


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
            "zeroId",
            "c1SubjectId",
            "screeningNumber",
            "site",
            "siteCode",
            "siteName",
            "registrationDate",
            "nscAssignment",
            "nccComments",
            "centralReviewDueDate",
            "overallStatus",
            "trafficLight",
            "missingCount",
            "pendingCount",
            "completeCount",
            "overdueCount",
            "isHidden",
            "fieldValues",
            "lastSyncedAt",
            "updatedAt",
        }
        assert expected_keys.issubset(subject.keys())


@pytest.mark.contract
def test_subject_table_filters_and_sort_contract(admin_client, imported_subject):
    status = imported_subject["overallStatus"]
    traffic_light = imported_subject["trafficLight"]
    response = admin_client.get(
        "/api/subjects?page=1&pageSize=10"
        f"&site=PYTEST&status={status}&trafficLight={traffic_light}&nsc=QA"
        "&sort=registrationDate:desc&showHidden=true"
    )
    assert response.status_code == 200, response.text
    rows = response.json()["data"]
    assert any(row["id"] == imported_subject["id"] for row in rows)
    assert all(row["siteCode"].upper() == "PYTEST" for row in rows)


@pytest.mark.contract
def test_subject_detail_contract(admin_client, imported_subject):
    subject_id = imported_subject["id"]
    response = admin_client.get(f"/api/subjects/{subject_id}")
    assert response.status_code == 200, response.text
    body = response.json()

    assert {"subject", "fields", "statusSummary"}.issubset(body)
    subject = body["subject"]

    assert subject["id"] == subject_id
    assert "subjectNumber" in subject
    assert "site" in subject
    assert isinstance(body["fields"], list)
    field_keys = {field["key"] for field in body["fields"]}
    assert {
        "registration_monitoring_status",
        "main_consent_type",
        "confirmed_cohort",
        "tumour_collection_date",
        "sample_submission_status",
    }.issubset(field_keys)
    assert {
        "overallStatus",
        "trafficLight",
        "requiredCount",
        "fieldStatuses",
    }.issubset(body["statusSummary"])


@pytest.mark.contract
def test_analytics_and_export_contract(admin_client):
    for path in ["/api/analytics/summary", "/api/analytics/by-site", "/api/analytics/by-status"]:
        response = admin_client.get(path)
        assert response.status_code == 200, response.text

    response = admin_client.get("/api/export/subjects?page=1&pageSize=25")
    assert response.status_code == 200, response.text
    header = response.text.lstrip("\ufeff").splitlines()[0].split(",")
    assert "zeroId" in header
    assert "nscAssignment" in header
    assert "overallStatus" in header
    assert "fieldValues" not in header
