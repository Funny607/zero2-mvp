import pytest


@pytest.mark.client_feedback
def test_only_nsc_assignment_is_manually_editable(admin_client, monitor_client, imported_subject):
    subject_id = imported_subject["id"]

    response = admin_client.patch(
        f"/api/subjects/{subject_id}/manual-fields",
        json={
            "fields": [{"key": "nsc", "value": "QA"}],
            "reason": "pytest client feedback: dashboard NSC assignment",
        },
    )
    assert response.status_code == 200, response.text
    assert "QA" in response.text

    # NCC / NSC comments should come from C1-EDC, not dashboard manual entry.
    response = admin_client.patch(
        f"/api/subjects/{subject_id}/manual-fields",
        json={
            "fields": [{"key": "ncc_comments", "value": "should not be dashboard editable"}],
            "reason": "pytest should reject EDC-sourced comments",
        },
    )
    assert response.status_code == 400, response.text
    problem = response.json()
    assert problem.get("status") == 400
    assert "fields.0.key" in problem.get("detail", "")
    assert problem.get("requestId")

    # NCC monitor should also be able to update NSC assignment.
    response = monitor_client.patch(
        f"/api/subjects/{subject_id}/manual-fields",
        json={
            "fields": [{"key": "nsc", "value": "MW"}],
            "reason": "pytest monitor NSC assignment",
        },
    )
    assert response.status_code == 200, response.text
    assert "MW" in response.text


@pytest.mark.client_feedback
def test_override_limited_to_approved_derived_fields(admin_client, imported_subject):
    subject_id = imported_subject["id"]

    response = admin_client.post(
        f"/api/subjects/{subject_id}/field-overrides",
        json={
            "fieldKey": "central_review_due_date",
            "value": "2026-07-30",
            "reason": "pytest approved due-date override",
        },
    )
    assert response.status_code in (200, 201), response.text

    response = admin_client.post(
        f"/api/subjects/{subject_id}/field-overrides",
        json={
            "fieldKey": "ncc_comments",
            "value": "do not override EDC comments",
            "reason": "pytest reject EDC override",
        },
    )
    assert response.status_code == 400, response.text
    problem = response.json()
    assert problem.get("status") == 400
    assert "fieldKey" in problem.get("detail", "")
    assert problem.get("requestId")


@pytest.mark.client_feedback
def test_bad_derived_date_override_returns_400_not_500(admin_client, imported_subject):
    subject_id = imported_subject["id"]

    response = admin_client.post(
        f"/api/subjects/{subject_id}/field-overrides",
        json={
            "fieldKey": "central_review_due_date",
            "value": "not-a-date",
            "reason": "pytest invalid date",
        },
    )
    assert response.status_code == 400, response.text
    assert response.status_code < 500
