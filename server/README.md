# RepoMind V4 service

The root Dockerfile produces the static demo. The [Render Blueprint](../render.yaml) builds [server/Dockerfile](Dockerfile), serves the same dashboard and API from one origin and provisions a PostgreSQL database. The free database expires after 30 days. Export any conversations you need before expiry. See [Render free service limits](https://render.com/docs/free).

## Configuration

Set secrets in the hosting dashboard. Never commit them or include them in a browser build.

- `DATABASE_URL` comes from the Blueprint. An external installation needs a PostgreSQL URL with appropriate transport security. The service creates tables from `schema.sql` at startup.
- The public origin defaults to `RENDER_EXTERNAL_URL`. Override `PUBLIC_URL` with an HTTPS origin for a custom domain. Register a dedicated GitHub OAuth App with callback `https://YOUR-HOST/auth/callback`. Configure `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` and restart. No private repository scopes are requested. GitHub tokens are discarded after fetching identity. Opaque sessions expire in seven days. Access logs are disabled to avoid logging the OAuth code.
- To enable optional hosted generation, configure `LLM_URL` with the full HTTPS chat completions URL, `LLM_MODEL`, `LLM_API_KEY` and `LLM_USER_IDS` with comma-separated numeric GitHub IDs. The signed-in header shows the ID. Each allowed account can make 20 requests per database day, including failed requests. Set a separate spending cap at the provider. Guests and all other users retain search.
- Check `/healthz` and `/api/me` for readiness. OAuth and provider requests use test doubles in the integration suite. Test real login and generation after configuration. The service stores one chat snapshot per GitHub ID, repository and revision. Users explicitly save, restore or delete a copy. Login does not transfer browser history.

## Local checks

Use Python 3.12 and a disposable PostgreSQL database. Set `TEST_DATABASE_URL` in the environment. Tests create and remove an isolated schema. Never use the production database for tests.

```bash
python -m pip install -r server/requirements.txt
python -m unittest server.test_api -v
python dashboard.py . --focus repomind.py --include-context --out /tmp/repomind-v4.html
DASHBOARD_FILE=/tmp/repomind-v4.html uvicorn server.app:app --no-access-log
```

The local preview runs in guest mode unless configured. Secure session cookies require HTTPS. To build the service image from the repository root, run `docker build -f server/Dockerfile -t repomind-v4 .`. The bundled sample contains published source excerpts. Keep private files outside the build context.
