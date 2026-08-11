# Clinical One UAT acceptance registry

This directory intentionally contains no acceptance record in source control.

The acceptance command creates a record only after the project team supplies
and explicitly accepts a sanitized real v6 report whose `overall` value is
`PASS`. The evidence may be a normal incremental run with observed subjects or
an exact approved-subject REPROCESS UAT. Records are immutable JSON documents
named `<acceptance-id>.json` and pinned at runtime by their canonical SHA-256
fingerprint.

The customer-authorised record permits manual FULL, INCREMENTAL, REPROCESS, and
scheduled INCREMENTAL sync in the ZERO2 Clinical One TEST context with exact
published v6. Production sync remains false.
