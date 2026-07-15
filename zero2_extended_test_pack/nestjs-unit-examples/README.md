# NestJS Unit Test Examples

These are example Jest/NestJS unit tests for future Sprint 2 internal service tests.

They are not run by the Python pytest command. To use them:

1. Copy the `.spec.ts` files into the backend `src` tree or a `test/unit` directory.
2. Add Jest configuration if not already present.
3. Mock Data API classes and Prisma dependencies as shown.
4. Run with `npm test` or a project-specific Jest command.

Recommended service-level tests:

- `ManualFieldService`
  - accepts only `nsc`
  - rejects `ncc_comments`
  - rejects unknown field key
  - writes audit log for NSC updates

- `FieldOverrideService`
  - accepts `central_review_due_date`
  - rejects EDC/C1 fields
  - rejects invalid date with `BadRequestException`, not Prisma 500
  - writes audit log
