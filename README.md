# LiteList

![Logo](./static/icons/icon-no-bg.svg)

A demo to-do list app for [sorrymint](https://github.com/sorrymint) to learn backend as a service (BaaS).
It is a learning project, not a template for production use.

See [PROJECT_PLAN.md](./PROJECT_PLAN.md) for the architecture, current status, and next steps.

## AI Disclosure

This project was created with the help of AI tools.
I used this project not only to learn about BaaS, but also to learn how to work effectively with AI. I am learning to use AI tools to help me write code, documentation, and tests. I am also learning to use AI tools to help me understand and debug code.

## Quick start

Run Supabase commands to create local Supabase environment.
Account deletion requires the Supabase `service_role` key. For local development, run
`npx supabase status` and copy the value labeled `service_role key`. For a hosted project, find
it in the Supabase dashboard under **Project Settings → API Keys → Legacy API Keys → `service_role`**.
Set `SUPABASE_SERVICE_ROLE_KEY` to that value in `.env`, then restart the dev server. Do not commit
this key or expose it to client-side code.

```bash
npm install # Install Project dependencies.
npx supabase start       # starts the local Supabase stack
npx supabase db reset    # applies migrations and seed data (deletes local data!)
npm run dev              # Starts the SvelteKit dev server
```

## Commands

| Command                                   | Purpose                                                                      |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| `npm run build`                           | Production build                                                             |
| `npm run check`                           | Svelte and TypeScript checks                                                 |
| `npm run test:unit -- --run`              | Unit tests                                                                   |
| `npm run test:db`                         | Database tests against the running local stack (access rules, invitations)   |
| `npm run test:e2e`                        | Playwright end-to-end tests                                                  |
| `npx supabase migration up`               | Apply new migrations without deleting local data                             |
| `npx supabase db reset`                   | Recreate the local database from migrations and seed                         |
| `npx supabase db push --remote --dry-run` | Show what would be pushed to the remote database without actually pushing it |
| `npx supabase db push --remote`           | Push changes to the remote database                                          |

> `test:db` needs `npx supabase start` and a seeded database. It cleans up its own lists, but each run leaves one extra
> test user until the next `db reset`.

### Browser tests

The Playwright suite builds and serves the application at `http://127.0.0.1:4173`. Configure
`.env` with the local Supabase URL, publishable key, and service-role key, and start local Supabase
and Mailpit before running `npm run test:e2e`. The service-role key is used only by the test
runner and server, never in the browser. The suite creates uniquely named users and cleans up only
those users and their data; it refuses to use a non-local Supabase URL. It does not reset the
database or clear the shared Mailpit inbox.

The Supabase redirect allowlist must include the `127.0.0.1:4173` callback and reset URLs in
`supabase/config.toml`. If the local stack was started before those entries were added, apply the
configuration by restarting it when safe; do not reset a shared database. The default local
configuration disables email confirmation. To exercise confirmation-enabled signup, run the
suite in a separately configured local environment with `E2E_CONFIRM_EMAIL=1`. Set
`E2E_TOKEN_HASH_RECOVERY=1` only when the optional token-hash recovery template is configured.
The local Auth rate limits may need increasing for a complete suite run.
Some tests intentionally describe behavior that is not yet implemented; see
`TESTING-PLAN.md` for verified coverage, known failures, and remaining gaps.

The GitHub Actions Playwright workflow starts an isolated local Supabase stack and supplies its
generated URL and keys to the build and tests. It does not require hosted Supabase secrets.

To test the task retention boundary and scheduled purge against the seeded local database, run
`npx supabase db query --file supabase/tests/soft_delete.sql`.

### Password recovery

The default Supabase reset email uses PKCE: request a reset from `/auth` and open its link in the
same browser and device. Locally, open the email in Mailpit at `http://127.0.0.1:54324`.

For hosted Supabase, add each application's `/auth/reset-password` URL to the Auth redirect
allowlist. Supabase's default email service is restricted to project team addresses and has
low rate limits; other recipients require custom SMTP. The recovery link creates a normal
authenticated session, which the app signs out after the password changes.

The optional `supabase/templates/recovery.html` template uses a token-hash link instead, allowing
the link to be opened in a different browser or device. Configure it explicitly if desired.

## Database

Schema changes live in `supabase/migrations`. Add a new migration file for each change; do not edit applied ones.
Tests are in `supabase/tests`. Supabase Auth owns `auth.users`; a trigger creates a matching `public.profiles` row.

Tasks can be restored by any list member for 14 days after deletion. A PostgreSQL `pg_cron` job
purges expired tasks every minute, so physical removal can occur up to a minute after expiry.
Apply migrations with `npx supabase migration up` locally or the normal Supabase deployment
workflow; the database must support and enable `pg_cron`. Deleting a list remains permanent and
immediately deletes all of its tasks, including tasks in the trash.

## Web UI Implementation

The complete Svelte 5 UI is now implemented. See [IMPLEMENTATION.md](./IMPLEMENTATION.md) for detailed architecture documentation.
