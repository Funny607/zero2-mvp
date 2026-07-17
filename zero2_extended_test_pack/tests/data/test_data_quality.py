import pytest

from zero2_extended_test_pack.tests.conftest import upload_csv


@pytest.mark.data_quality
def test_imported_data_visible_in_table_detail_export_and_audit(admin_client, make_csv, run_id):
    prefix = f"DQ-{run_id}"
    csv_path = make_csv(prefix, rows=2)

    response = upload_csv(admin_client, csv_path, mode="sync")
    assert response.status_code in (200, 201), response.text

    table = admin_client.get(f"/api/subjects?page=1&pageSize=10&search={prefix}&showHidden=true")
    assert table.status_code == 200, table.text
    rows = table.json()["data"]
    assert len(rows) >= 2
    assert all(row["zeroId"] == row["subjectNumber"] for row in rows)
    assert all(row["nscAssignment"] == "QA" for row in rows)
    assert all(row["centralReviewDueDate"] for row in rows)

    first = rows[0]
    detail = admin_client.get(f"/api/subjects/{first['id']}")
    assert detail.status_code == 200, detail.text
    assert first["subjectNumber"] in detail.text

    manual = admin_client.patch(
        f"/api/subjects/{first['id']}/manual-fields",
        json={"fields": [{"key": "nsc", "value": "DQ"}], "reason": "data quality audit test"},
    )
    assert manual.status_code == 200, manual.text

    audit = admin_client.get(f"/api/subjects/{first['id']}/audit")
    assert audit.status_code == 200, audit.text
    assert "data quality audit test" in audit.text or "DQ" in audit.text

    export = admin_client.get(f"/api/export/subjects?search={prefix}")
    assert export.status_code == 200, export.text
    assert prefix in export.text


@pytest.mark.data_quality
def test_dashboard_and_analytics_are_consistent_shapes(admin_client):
    summary = admin_client.get("/api/dashboard/summary")
    assert summary.status_code == 200, summary.text
    summary_body = summary.json()

    analytics = admin_client.get("/api/analytics/summary")
    assert analytics.status_code == 200, analytics.text
    analytics_body = analytics.json()

    assert summary_body["totalSubjects"] >= 0
    assert "total" in analytics_body
    assert analytics_body["total"] >= 0

    counted_statuses = sum(item["_count"]["overallStatus"] for item in analytics_body.get("statuses", []))
    assert counted_statuses <= analytics_body["total"]


@pytest.mark.data_quality
def test_hidden_subject_visibility_rule(admin_client, imported_subject):
    subject_id = imported_subject["id"]
    subject_number = imported_subject["subjectNumber"]

    response = admin_client.patch(
        f"/api/subjects/{subject_id}/hidden",
        json={"isHidden": True, "reason": "pytest hidden visibility rule"},
    )
    assert response.status_code == 200, response.text

    hidden_off = admin_client.get(f"/api/subjects?page=1&pageSize=10&search={subject_number}")
    assert hidden_off.status_code == 200, hidden_off.text
    assert all(row["id"] != subject_id for row in hidden_off.json()["data"])

    hidden_on = admin_client.get(f"/api/subjects?page=1&pageSize=10&search={subject_number}&showHidden=true")
    assert hidden_on.status_code == 200, hidden_on.text
    assert any(row["id"] == subject_id for row in hidden_on.json()["data"])

    # Restore for later tests.
    response = admin_client.patch(
        f"/api/subjects/{subject_id}/hidden",
        json={"isHidden": False, "reason": "pytest restore hidden subject"},
    )
    assert response.status_code == 200, response.text
