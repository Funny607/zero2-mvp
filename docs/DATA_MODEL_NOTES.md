# Data Model Notes

The database does not convert every C1/EDC question answer into a dashboard column.

Instead, it uses three layers:

```text
C1/EDC raw export or API data
        ↓
raw_c1_events        source trace/debug/reprocessing
        ↓
mapping logic        extract dashboard-relevant fields only
        ↓
subjects + monitoring_values + subject_statuses/current status
        ↓
manual_values / field_overrides / audit_logs for dashboard-created data
```

This means:

- raw C1/EDC rows are retained for traceability;
- dashboard pages query current mapped values, not every source row;
- C1/EDC remains the source of truth for clinical values;
- dashboard-generated operational values such as NSC assignment are stored separately.
