# Client Feedback Changes

Based on client communication, the backend has been adjusted as follows.

## Manual dashboard fields

Only `NSC Assignment` is manually editable in the dashboard.

Allowed manual field:

```text
nsc
```

Rejected manual fields include:

```text
ncc_comments
central_review_status
main_consent_verified
sample_comments
other C1/EDC sourced fields
```

## C1/EDC comments

`ncc_comments` / `NSC Comments` are treated as C1/EDC sourced fields. They are imported or synchronized from C1/EDC and cannot be manually edited in the dashboard.

## CSV upload retained

Clinical One CSV upload is retained for:

- local testing;
- backup import;
- C1 API outage fallback;
- importing an EDC-downloaded CSV when API sync would be too slow or unavailable.

Legacy XLS/XLSX parsing was removed in Batch 4 because Sprint 1 specifies the
Clinical One CSV report and the previous spreadsheet parser has unpatched
security vulnerabilities.

Default upload is async to avoid long HTTP request blocking.

## Role rules

| Action | ADMIN | NCC_MONITOR | READ_ONLY |
|---|---:|---:|---:|
| View dashboard/subjects | yes | yes | yes |
| Edit NSC assignment | yes | yes | no |
| Field override | yes | yes | no |
| Clinical One CSV import/history | yes | no | no |
| Sync refresh | yes | yes | no |
