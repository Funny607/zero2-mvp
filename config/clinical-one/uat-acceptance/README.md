# Clinical One UAT acceptance registry

This directory intentionally contains no acceptance record in source control.

Batch 7J creates a record only after the project team supplies and explicitly
accepts a sanitized Batch 7I report whose `overall` value is `PASS`. Records are
immutable JSON documents named `<acceptance-id>.json` and pinned at runtime by
their canonical SHA-256 fingerprint.

An acceptance authorizes only a manual incremental sync in the ZERO2 Clinical
One TEST context with published Stage 1 mapping v4. It does not authorize FULL
sync, reprocessing, automatic scheduling, or production sync.
