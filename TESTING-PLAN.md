# Testing Plan

Below is a list of all pages of the site.
Each item has sub-items for the tests that should be run on that page.
This website should have Playwright end-to-end tests for the entire client flow, but this is a checklist of what to test.

Use the running application and local Supabase with isolated test users and lists. See
`README.md`, `.env.example`, and `supabase/seed.sql` for setup and local fixtures. Do not reset
a shared database or delete shared accounts as test cleanup. Use separate browser contexts for
owners, members, and outsiders; clean up only test-created data. Account deletion needs a local
service-role key on the server, never in browser code.

Playwright is already configured in `playwright.config.ts`: it builds and serves the app on port
4173 and discovers `*.e2e.ts` / `*.e2e.js` files. There is an example demo test and a reset-form
test already; the `*.spec.ts` auth and database tests are Vitest tests, not full browser flows.
The config currently has no `baseURL`, although the demo test uses a relative URL; configure a
test base URL or navigate with absolute URLs when implementing the suite.
For actual email links, use local Mailpit and configure the local Supabase redirect allowlist for
the exact test origin, including port 4173. Local email confirmation is off by default, so test
both confirmation-enabled and confirmation-disabled signup in appropriately configured environments.
Use controlled fixtures for expired invitations and deleted-task retention rather than waiting
days. Assert persisted state after reload and across user sessions, not only immediate UI updates.

This checklist describes the implemented site and the expected end-to-end behavior. Unchecked
items are not claims that a feature already works; record any discovered defects rather than
changing the expected behavior to make tests pass.

Checked items indicate the listed behavior was exercised, not a measured coverage percentage.
An unchecked item may have partial coverage, a failing assertion, or require another environment.

### Findings from local browser tests

On November 30, 2026, the full 78-test suite ran against local Supabase and Mailpit:
75 passed, one failed, and two were skipped. These are test counts, not a measurement of
application coverage.

- A refresh failure after a successful task removal does not show the expected alert. The test
  verifies that the removal persisted; the failed SvelteKit data load replaces the page with a
  500 error page instead of leaving the component in place to display the alert.
- Confirmation-enabled signup and optional token-hash recovery were skipped; they need separately
  configured environments. Expired email links and injected server-side failures remain untested.
- Signup validation tests previously omitted password confirmation, so the display-name cases
  could pass because of a confirmation error instead. They now submit a matching confirmation and
  assert the specific validation message. The reset referrer test now inspects a cross-origin
  browser request rather than checking only the response header.
- `npm run check` passes. Repository-wide lint still fails on existing documentation formatting
  and unrelated lint errors.
- Authentication now falls back to the list dashboard for external redirect destinations. Password
  recovery again reports upstream 429/5xx exchange failures as temporary errors.
- Invite-creation HTTP failures now display an alert.

### Intermittent Playwright failures

On December 29, 2026, two tests failed locally and passed on a subsequent run. Their causes are
not yet confirmed:

- `src/routes/auth/reset-password/password-reset.e2e.ts`: the test expected the empty-token
  message, but received the invalid-or-expired message. Investigate whether clearing the hidden
  input is reliably reflected in the submitted form; inspect the request body and form state.
- `tests/e2e/lists.e2e.ts`, "task sections open and close and input is limited to 500 characters":
  the 500-character task was missing after reload. Investigate whether reloading immediately
  after clicking Add interrupts the save; wait for and verify the successful save before reloading,
  while retaining the persistence assertion.

## /

The public landing page for signed-out visitors. Signed-in users are redirected.

- [x] An anonymous visitor can load and reload `/`; a signed-in user is redirected to `/lists`.
- [x] Session state survives a reload, and signing out prevents later access to protected pages.
- [x] Sign In and Sign Up both lead to `/auth`.
- [x] The screenshot carousel wraps, jumps to a slide, and works from the keyboard.
- [x] FAQ items expand from the keyboard, and the page does not scroll sideways at 320px.
- [x] A session verification failure returns an error instead of being treated as signed out.

## /auth

Login / Sign Up page.

- [x] New Users, both password fields must match.
- [x] Sign in with valid credentials and reach `/lists`; reject missing or invalid credentials.
- [x] Sign up with a valid email, password and display name; verify the new account and its profile. Exercise duplicate signup.
- [x] Require a nonblank display name of at most 100 characters, email and password; check whitespace and boundary values.
- [x] Check password visibility controls and validation for password and confirmation. Test a direct signup submission with mismatched confirmation.
- [x] With email confirmation disabled, signup creates a session and opens `/lists`.
- [ ] With email confirmation enabled, show confirmation instructions and require confirmation before sign-in.
- [x] Display the password-updated message after recovery and handle backend/auth errors without reporting success.
- [x] A signed-in user visiting `/auth` is redirected to `/lists`.
- [x] Open an invitation while signed out, sign in or sign up, and preserve the intended invitation destination.

## /auth/callback

Email confirmation callback.

- [ ] Follow a valid confirmation link in the signup browser, return to `/auth`, and sign in successfully.
- [ ] Missing, invalid, expired or reused codes show an error rather than creating a usable session.
- [ ] Verify confirmation signs out the temporary session; report exchange or sign-out failures.

## /auth/forgot-password

Request a password recovery email.

- [x] Open the page from sign-in, submit a valid email, and show the same non-enumerating success message for known and unknown accounts.
- [ ] Require an email, handle invalid input and delivery errors, and allow navigation back to sign-in.
- [x] Open the actual local recovery email and follow its link using the configured test origin.

## /auth/reset-password

Verify a recovery link and set a new password.

- [x] Follow the default PKCE link in the same browser and device; remove the code from the URL after verification.
- [ ] If the optional token-hash email template is configured, confirm a valid link in a different browser and remove the token from the URL after verification.
- [ ] Handle missing, invalid, expired and reused links, failed verification, and expired sessions; offer a way to request a new link. Actual expiry and upstream failures need controlled fixtures.
- [x] Require and match the new password and confirmation; test password visibility and backend password-policy errors.
- [x] A successful reset signs out, returns to `/auth` with confirmation, rejects the old password and accepts the new one.
- [x] Verify recovery responses use the intended referrer policy and reject cross-origin form submissions.

## /account

Account information and account actions for a signed-in user.

- [x] Anonymous visitors are redirected to `/auth`; show the signed-in account information.
- [x] Show the email, profile picture picker and Back to Lists link.
- [x] Validate image selection; preview, position, zoom, cancel, save and replace a
  picture; verify the saved picture after reload.
- [x] Check picker and server crop agreement for EXIF orientations and panoramic
  images; exercise crop geometry and server image validation in component and
  unit tests.
- [ ] Test picture removal when implemented. Cover processing, cleanup and
  profile-update failures, concurrent uploads and account deletion, and retries.
- [ ] Verify Sharp and a near-25 MiB upload in a Vercel preview using the target
  Supabase configuration; local tests alone do not verify deployment.
- [x] Require the deletion-confirmation checkbox before deleting; leave it unchecked and verify no account data changes.
- [x] Confirm account deletion using a disposable test account.
- [x] After deletion, verify the session is cleared, login fails, owned lists and their active and deleted tasks are removed, and memberships on other users' lists are removed.
- [ ] Surface account deletion failures; do not claim deletion succeeded when the server could not delete the account.

## /lists

Dashboard for lists owned by or shared with the user.

- [x] Redirect anonymous visitors to `/auth`; show only the user's owned and shared lists, with the correct ownership indicators.
- [x] Show the empty state for a user with no lists and navigate to account and individual lists.
- [x] Display the signed-in user's picture in the account link.
- [x] Sign out from the dashboard, land on `/`, and verify protected pages cannot be accessed using the old session.
- [x] Create a list with a valid name, including leading/trailing whitespace; verify the trimmed name and ownership persist after reload.
- [x] Reject empty and whitespace-only names and names exceeding 120 characters; exercise the database limit and failure feedback.
- [x] Delete an owned list, including cancellation and confirmation; verify its active tasks, deleted tasks, memberships and invitations are no longer accessible.
- [x] A shared-list member cannot delete the owner's list; another user cannot see or access it.
- [x] Exercise loading/submission/error states and repeated submissions without creating unintended duplicate lists. List-creation and deletion errors are visible and announced.

## /lists/[id]

Tasks, trash, list sharing and membership for one list.

- [x] Redirect anonymous visitors to `/auth`; show the correct list, task counts, members and ownership state for an owner and member.
- [x] Handle nonexistent, malformed and inaccessible list IDs without revealing another user's data.
- [x] Navigate back to the dashboard and verify list state survives reload.
- [x] Add a task, trim surrounding whitespace, show it in the active list, and persist it after reload.
- [x] Reject empty and whitespace-only task titles and titles exceeding 500 characters; exercise the database limit and failed submissions.
- [x] Mark an active task complete and incomplete; verify counts, visual state and persistence for both owner and member.
- [x] Expand and collapse the Completed and Removed sections; verify their counts and empty states.
- [x] Delete active and completed tasks and verify they move to trash rather than disappear permanently.
- [x] Restore a deleted task within 14 days; verify its title and completion state, active count and persistence.
- [ ] Test the 14-day restore boundary with controlled timestamps: expired tasks cannot be restored, and the scheduled purge eventually removes them.
- [x] Verify active, deleted and empty states, including repeated delete/restore attempts and tasks belonging to a different list.
- [x] Confirm an owner and a member can add, complete, delete and restore tasks; an outsider cannot.
- [x] Open and close the members and invite panels; verify they are mutually exclusive and show the owner and shared members with correct permissions.
- [x] Display a collaborator's picture in the members panel.
- [x] As owner, generate and copy a usable seven-day invitation link and accept it in another user context; check clipboard permission failures and repeated actions.
- [x] As owner, remove a member, including cancellation if offered; verify the removed user loses access after reload.
- [x] As a member, leave a shared list, including cancellation if offered; verify it disappears and access is revoked.
- [x] Members cannot generate owner-only invitations, remove other members or delete the list; owner cannot accidentally leave their own list through the UI.
- [x] List-name input has an accessible aria-label; members and invite panel buttons expose aria-expanded state.
- [⚠️] Exercise task loading, failed requests, status announcements and retry paths. Clipboard, remove-member, leave and invitation failures are announced; refresh failure after task removal needs investigation.

## /invite/[token]

Preview and accept a shared-list invitation.

- [x] An anonymous visitor is sent to sign-in with the invitation destination; test the complete sign-in/sign-up and return flow.
- [x] A valid invitation displays the correct list name before acceptance.
- [x] Accept as another user, reach the list, and verify membership and the shared dashboard entry after reload.
- [x] Skip without joining or revoking the invitation; return to the dashboard.
- [x] An existing member or owner opening a valid link goes directly to the list without duplicate membership.
- [x] Test reusable invitations with multiple users, and invalid, expired, revoked and deleted-list invitations.
- [x] If an invitation becomes invalid between preview and acceptance, show failure and announce the error accessibly.

## /demo/playwright

Existing demo page, separate from the application flows.

- [x] The "Playwright e2e test demo" heading renders; keep the existing heading smoke test. The separate demo-links component is not mounted here.

## API requests used by the pages

Use Playwright request contexts alongside browser interactions to check server-side access, not
just hidden buttons. Row-level security may make an inaccessible resource appear as not found.

- [x] Anonymous requests to list, task, invitation and membership mutation endpoints are rejected.
- [x] `POST /api/lists` validates names (max 120 chars), rejects oversized names and malformed JSON, and creates a list owned by the authenticated user.
- [x] `DELETE /api/lists/[id]` permits the owner only and rejects missing or inaccessible lists.
- [x] Task creation, completion, detail saves and removal enforce membership and list/task association; validate input and reject malformed JSON.
- [x] Task detail saves require the current lock, reject invalid values and preserve task data on a lost lock.
- [x] Lock acquisition excludes other members, hides the token, and renew/release reject invalid or replaced tokens.
- [x] Verify list badges, local-time overdue boundaries, edit-page lock lifecycle and draft preservation through the browser.
- [x] `POST /api/lists/[id]/tasks/[taskId]/restore` enforces membership, deletion state and the 14-day retention limit.
- [x] `POST /api/lists/[id]/invite` is owner-only; test the default seven-day expiry, valid boundaries and rejection of nonnumeric, nonpositive and over-30-day expiry.
- [x] `POST /api/invite/[token]` requires authentication and rejects invalid, expired and revoked invitations with accessible error announcements.
- [x] `DELETE /api/lists/[id]/members/[userId]` is owner-only; `POST /api/lists/[id]/members/leave` cannot be used by an outsider to change membership.
- [x] Exercise malformed input, missing resources and backend failures without cross-user data leakage or unintended changes.

## Across the site

- [ ] Check usable layouts at mobile and desktop widths, long names and titles, and no blocked or clipped primary controls.
- [ ] Navigate and operate forms, dialogs and actions with keyboard; verify accessible labels, focus and error announcements.
- [ ] Check the list-name field's accessible label, panel expanded state, clipboard feedback and invitation error announcements; these may need accessibility fixes.
- [ ] Check navigation, refresh, browser back/forward and session expiration without exposing protected content.
- [x] Verify the page icon and web app manifest load; do not assume offline support or installability beyond what the app implements.

## Remaining work

Resolve the documented failures and type errors, exercise the skipped configurations, and complete
the unchecked cases above. The existing keyboard, history, and viewport tests cover selected
controls and pages, not the whole site. No code-coverage instrumentation has been run.

Profile picture storage tests cover staging ownership, denied client writes and authorized
collaborator reads. Further checks are needed for access changes, expired URLs, abandoned
objects, cleanup failures and concurrent operations. The user reported applying the profile
picture migration remotely; verify the migration and server-only service-role key in each
target environment before deploying.
