# ZERO2 frontend replacement

This package keeps the Phase 6 release-candidate backend and replaces the web
container's runtime UI with the approved ZERO2 clinical monitoring interface.

## Runtime architecture

- `api`, `worker`, `migrate`, `storage-init`, and PostgreSQL are unchanged.
- `web` remains a Vite production build served by unprivileged Nginx.
- Browser API calls default to the same-origin `/api/v1` path.
- Nginx proxies `/api/*` to the API container, so no second frontend process is
  required for the Docker deployment.
- `VITE_API_BASE_URL` remains available for standalone frontend development.

## Locked UI decisions

- The unauthenticated page contains email, password, and one `Login` action.
- Interactive demo and backend-connection controls are not present.
- The personal Saved Filters sidebar is not present.
- The ZERO2 SVG favicon replaces the previous generic application icon.

## Local deployment

From the extracted `zero2-mvp` directory:

```powershell
npm.cmd run dev:up
```

Open `http://127.0.0.1:8080`. The web container and API are deployed together.

For a disposable local database whose stored password no longer matches `.env`,
follow the explicit volume-recreation guidance printed by `dev:up`. Never remove
a database volume that contains data you need to retain.
