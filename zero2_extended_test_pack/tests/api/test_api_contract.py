import pytest
import requests
import uuid


@pytest.mark.contract
def test_public_health_contract(base_url):
    live = requests.get(f"{base_url}/api/health/live", timeout=30)
    assert live.status_code == 200, live.text
    assert live.json() == {"status": "ok"}

    ready = requests.get(f"{base_url}/api/health/ready", timeout=30)
    assert ready.status_code == 200, ready.text
    assert ready.json() == {
        "status": "ready",
        "database": "reachable",
        "storage": "writable",
    }

    system = requests.get(f"{base_url}/api/health/system", timeout=30)
    assert system.status_code == 200, system.text
    assert system.json()["status"] == "operational"
    assert system.json()["database"] == "reachable"
    assert system.json()["storage"] == "writable"
    assert system.json()["worker"] == "reachable"
    assert system.json()["activeWorkers"] >= 1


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
    response = admin_client.get(
        "/api/subjects",
        params={
            "page": 1,
            "pageSize": 10,
            "search": imported_subject["subjectNumber"],
            "showHidden": "true",
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()

    assert "data" in body
    assert "pagination" in body
    assert isinstance(body["data"], list)
    assert body["pagination"]["page"] == 1
    assert body["pagination"]["pageSize"] == 10
    assert len(body["data"]) == 1

    subject = body["data"][0]
    assert subject["id"] == imported_subject["id"]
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
    site_code = imported_subject["siteCode"]
    nsc_assignment = imported_subject["nscAssignment"]
    response = admin_client.get(
        "/api/subjects",
        params={
            "page": 1,
            "pageSize": 10,
            "search": imported_subject["subjectNumber"],
            "site": site_code,
            "status": status,
            "trafficLight": traffic_light,
            "nsc": nsc_assignment,
            "sort": "registrationDate:desc",
            "showHidden": "true",
        },
    )
    assert response.status_code == 200, response.text
    rows = response.json()["data"]
    assert [row["id"] for row in rows] == [imported_subject["id"]]
    assert all(row["siteCode"].upper() == site_code.upper() for row in rows)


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

    stage_response = admin_client.get(f"/api/subjects/{subject_id}/stages/stage1")
    assert stage_response.status_code == 200, stage_response.text
    projection = stage_response.json()
    assert projection["stage"]["stageKey"] == "stage1"
    assert projection["stage"]["ruleVersion"] == "stage1-v2"
    assert isinstance(projection["fields"], list)
    projected_keys = {field["fieldKey"] for field in projection["fields"]}
    assert {"registration_date", "nsc", "central_review_due_date"}.issubset(
        projected_keys
    )


@pytest.mark.contract
def test_stage2_report_empty_state_and_rebuild_contract(
    admin_client, viewer_client, imported_subject
):
    subject_id = imported_subject["id"]

    initial = viewer_client.get(f"/api/subjects/{subject_id}/reports")
    assert initial.status_code == 200, initial.text
    body = initial.json()
    assert body["clinicalFieldsReadOnly"] is True
    assert body["emptyState"] == "NOT_APPLICABLE"
    assert body["subjectReportCount"] == 0
    assert body["data"] == []
    assert body["stage"]["stageKey"] == "stage2"
    assert body["stage"]["ruleVersion"] == "stage2-draft-v1"

    rebuilt = admin_client.post(f"/api/subjects/{subject_id}/reports/rebuild")
    assert rebuilt.status_code == 201, rebuilt.text
    assert rebuilt.json()["stage"]["overallStatus"] == "NOT_APPLICABLE"
    assert rebuilt.json()["reportCount"] == 0

    forbidden = viewer_client.post(f"/api/subjects/{subject_id}/reports/rebuild")
    assert forbidden.status_code == 403, forbidden.text


@pytest.mark.contract
def test_configuration_filter_lifecycle_contract(
    admin_client, viewer_client, imported_subject
):
    profile_key = f"pytest-{uuid.uuid4().hex[:12]}"
    document = {
        "schemaVersion": "1.0",
        "profile": {
            "key": profile_key,
            "name": "Pytest Subject Filters",
            "description": "Non-clinical extended-test configuration",
        },
        "filters": [
            {
                "key": "site",
                "label": "Site",
                "sourceKind": "BUILTIN",
                "fieldKey": "site",
                "stageKey": None,
                "operator": "IN",
                "valueType": "TEXT",
                "allowedValues": None,
                "isEnabled": True,
                "displayOrder": 10,
            },
            {
                "key": "subject_number",
                "label": "ZERO ID",
                "sourceKind": "BUILTIN",
                "fieldKey": "subject_number",
                "stageKey": None,
                "operator": "EQUALS",
                "valueType": "TEXT",
                "allowedValues": None,
                "isEnabled": True,
                "displayOrder": 20,
            },
        ],
    }

    imported = admin_client.post("/api/configurations/import", json=document)
    assert imported.status_code == 201, imported.text
    version = imported.json()
    assert version["status"] == "DRAFT"
    assert version["versionNumber"] == 1

    validated = admin_client.post(
        f"/api/configurations/{profile_key}/versions/1/validate"
    )
    assert validated.status_code == 201, validated.text
    assert validated.json()["report"]["valid"] is True

    activated = admin_client.post(
        f"/api/configurations/{profile_key}/versions/1/activate"
    )
    assert activated.status_code == 201, activated.text
    assert activated.json()["status"] == "ACTIVE"

    exported = viewer_client.get(f"/api/configurations/{profile_key}/export")
    assert exported.status_code == 200, exported.text
    exported_document = exported.json()
    assert exported_document["schemaVersion"] == "1.0"
    assert exported_document["profile"] == document["profile"]
    assert exported_document["filters"][0]["key"] == "site"
    assert exported_document["filters"][0]["operator"] == "IN"

    queried = viewer_client.post(
        f"/api/configurations/{profile_key}/query/subjects",
        json={
            "filters": [
                {"key": "site", "value": ["PYTEST"]},
                {
                    "key": "subject_number",
                    "value": imported_subject["subjectNumber"],
                },
            ]
        },
    )
    assert queried.status_code == 200, queried.text
    body = queried.json()
    assert body["configuration"]["versionNumber"] == 1
    assert any(row["id"] == imported_subject["id"] for row in body["data"])

    forbidden = viewer_client.post("/api/configurations/import", json=document)
    assert forbidden.status_code == 403, forbidden.text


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
