# LiteList project plan

## Current state

**Done**

- Auth: sign up, sign in, sign out, cookie sessions verified server-side (`src/hooks.server.ts`, `src/routes/+page.server.ts`),
  and an email-confirmation callback (`src/routes/auth/callback`). Local email confirmation is currently off.
- Database (`supabase/migrations`, applied locally): tables `profiles`, `lists`, `list_members`, `tasks`, `invitations`;
  row-level security (RLS) policies; column-level write grants; triggers for `updated_at` and profile creation; and
  functions `is_list_member`, `is_list_owner`, `create_list_invitation`, `preview_list_invitation`,
  `accept_list_invitation`, `revoke_list_invitation`. Invitation tokens are stored only as SHA-256 hashes.
- Seed data: two dev users, sample lists, tasks, and an invitation (`supabase/seed.sql`).
- Tests: 9 unit tests (`npm run test:unit -- --run`) and 26 database tests (`npm run test:db`) covering profiles, anonymous
  denial, list/task access, invitations (reuse, expiry, revocation), membership, and cascading deletion.
- List and task screens, and the invitation UI (create link, preview, accept, manage members).
- Task descriptions, priority, due dates, creator/editor stamps and edit locks
  are implemented against the local migration. Remote deployment is pending.
- Add Soft Delete for tasks. Allow users to restore deleted tasks for a limited time (e.g., 14 days) before permanent deletion.
- Add Favicon and app icon.
- PWA (make sure mobile has icon)
- Add icon to sign up page.
- Password Sign Up, Add double type in password field, and confirm password match.
  - Allow user to show/hide password field.
- Password reset; end-to-end test of email confirmation redirects (callback is allow-listed for ports 5173 and 3000).
- Account page.
  - Add a "delete account" button.
- Profile picture upload, replacement, and display on the account page, lists
  dashboard, and list members panel. See [IMPLEMENTATION.md](./IMPLEMENTATION.md).
- Complete Playwright end-to-end tests for the entire client flow; see [TESTING-PLAN.md](./TESTING-PLAN.md).

**Not done**

- Have GitHub Actions run the tests on every push and pull request.
- Work on overall UI copy
- Dark mode (in user settings)
- Add drop down menu for sign up section of the landing page.
- Profile picture follow-up:
  - Add picture removal and safely clear the profile reference before deleting
    the old object.
  - Harden concurrent upload/account deletion and deletion retries. Add a
    scheduled Storage API cleanup with retries and a grace period for abandoned
    uploads and unreferenced pictures.
  - Complete failure and concurrency tests, and verify production deployment and
    near-limit uploads; see [TESTING-PLAN.md](./TESTING-PLAN.md).
- Encrypt Task content in the database, so that only the client can read it.
  - The server should not be able to read task content.
- Star tasks

## Task details: summary and remaining work

The task edit page supports a Markdown description (up to 10,000 characters),
low/medium/high priority, an optional date and time, and creator and last-editor
information. Date-only values stay on the same calendar day; timed values are
shown in the viewer's time zone. List rows show relevant priority, due, overdue
and description indicators. Older tasks have an unknown creator; people no
longer in the list are shown as former members. Completing, removing or
restoring a task does not change its last-editor information.

Editing uses a per-task lock: it renews every 30 seconds, expires after two
minutes without renewal, and is released on save or leaving the page. A lost
lock prevents saving while preserving the draft; other members can still
complete or remove a locked task. Markdown is rendered without raw HTML or
images. Sorting and filtering, quick-add details, reminders, assignees,
starred tasks, uploads and encryption were outside this feature's scope.

The prior implementation plan reported the migration and database tests
complete locally, with remote deployment still pending. Remaining work:

- Verify migration of existing rows, including unknown creators, and review the
  local seed and database coverage. Preserve date-only/timestamp exclusivity,
  permissions, lock concurrency and existing soft-delete behavior.
- Finish unit and component coverage for validation, dates, time zones, overdue
  boundaries and person stamps; finish the remaining desktop/mobile UI review.
- Complete end-to-end coverage for creator/editor stamps across members,
  completion preserving last-editor details, keyboard use, a 320px layout and
  existing list/API flows. The known failed-invalidation issue is described in
  [TESTING-PLAN.md](./TESTING-PLAN.md).
- Add database and unit tests to CI alongside Playwright.
- Coordinate the remote migration and application release. The migration
  revokes direct title updates, so the old app cannot edit titles after the
  migration; allow for a brief interruption and verify the replacement flow
  immediately after deployment. Preview the remote migration before applying
  it; do not deploy it separately before the replacement API and UI are ready.
