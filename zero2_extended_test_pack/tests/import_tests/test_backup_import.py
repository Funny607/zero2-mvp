import time
import pytest

from zero2_extended_test_pack.tests.conftest import upload_csv


@pytest.mark.import_test
def test_backup_import_success_and_search(admin_client, make_csv, run_id):
    prefix = f"SYNC-{run_id}"
    csv_path = make_csv(prefix, rows=5)

    response = upload_csv(admin_client, csv_path, timeout=120)
    assert response.status_code in (200, 201), response.text
    body = response.json()
    assert body["totalRows"] == 5
    assert body["failedRows"] == 0

    response = admin_client.get(f"/api/subjects?page=1&pageSize=10&search={prefix}&showHidden=true")
    assert response.status_code == 200, response.text
    assert len(response.json()["data"]) >= 5


@pytest.mark.import_test
def test_async_backup_import_returns_batch_and_can_be_polled(admin_client, make_csv, run_id):
    prefix = f"ASYNC-{run_id}"
    csv_path = make_csv(prefix, rows=20)

    response = upload_csv(
        admin_client,
        csv_path,
        wait_for_completion=False,
        timeout=60,
    )
    assert response.status_code == 202, response.text
    body = response.json()
    assert "id" in body
    batch_id = body["id"]

    final_batch = None
    for _ in range(60):
        poll = admin_client.get(f"/api/import/batches/{batch_id}")
        assert poll.status_code == 200, poll.text
        final_batch = poll.json()
        if final_batch.get("status") in ("SUCCESS", "PARTIAL_SUCCESS", "FAILED"):
            break
        time.sleep(1)

    assert final_batch is not None
    assert final_batch["status"] in ("SUCCESS", "PARTIAL_SUCCESS"), final_batch
    assert final_batch.get("totalRows", 0) >= 20

    response = admin_client.get(f"/api/subjects?page=1&pageSize=25&search={prefix}&showHidden=true")
    assert response.status_code == 200, response.text
    assert len(response.json()["data"]) >= 20


@pytest.mark.import_test
def test_dirty_csv_is_rejected_atomically_not_server_error(
    admin_client, make_csv, run_id
):
    prefix = f"DIRTY-PYTEST-{run_id}"
    csv_path = make_csv(prefix, rows=3, dirty=True)

    response = upload_csv(admin_client, csv_path)
    assert response.status_code in (200, 201), response.text
    body = response.json()
    assert body["status"] == "FAILED", body
    assert body["totalRows"] == 4, body
    assert body["insertedRows"] == 0, body
    assert body["updatedRows"] == 0, body
    assert body["failedRows"] == body["totalRows"], body

    subjects = admin_client.get(
        f"/api/subjects?page=1&pageSize=10&search={prefix}&showHidden=true"
    )
    assert subjects.status_code == 200, subjects.text
    assert subjects.json()["data"] == [], subjects.text


@pytest.mark.import_test
def test_malformed_csv_and_non_csv_return_400_not_500(admin_client, tmp_path, run_id):
    malformed = tmp_path / f"MALFORMED-{run_id}.csv"
    malformed.write_text('subjectNumber,site,registrationDate\n"unterminated,row\n', encoding="utf-8")

    response = upload_csv(admin_client, malformed)
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "FAILED", response.text
    assert response.json()["failedRows"] >= 1

    text_file = tmp_path / f"NOTCSV-{run_id}.txt"
    text_file.write_text("not a csv", encoding="utf-8")
    with text_file.open("rb") as f:
        response = admin_client.post(
            "/api/import/baseline",
            files={"file": (text_file.name, f, "text/plain")},
            timeout=60,
        )
    assert response.status_code == 400, response.text
    assert response.status_code < 500
