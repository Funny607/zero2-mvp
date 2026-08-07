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
def test_stage1_contract_exposes_nsc_as_the_only_local_write(admin_client):
    response = admin_client.get("/api/subjects/stage-definitions/stage1")
    assert response.status_code == 200, response.text
    contract = response.json()
    fields = {field["key"]: field for field in contract["fields"]}

    assert fields["nsc"]["editable"] is True
    assert fields["nsc"]["overrideable"] is False
    assert fields["central_review_due_date"]["editable"] is False
    assert fields["central_review_due_date"]["overrideable"] is False
    assert "overrideFieldKey" not in contract["dueDateRule"]
    assert contract["effectiveValuePrecedence"] == ["MANUAL", "C1", "DERIVED"]


@pytest.mark.client_feedback
def test_retired_override_and_hide_routes_are_not_exposed(admin_client, imported_subject):
    subject_id = imported_subject["id"]

    response = admin_client.post(
        f"/api/subjects/{subject_id}/field-overrides",
        json={
            "fieldKey": "central_review_due_date",
            "value": "2026-07-30",
            "reason": "pytest route-closure check",
        },
    )
    assert response.status_code == 404, response.text

    response = admin_client.patch(
        f"/api/subjects/{subject_id}/hidden",
        json={
            "isHidden": True,
            "reason": "pytest route-closure check",
        },
    )
    assert response.status_code == 404, response.text
