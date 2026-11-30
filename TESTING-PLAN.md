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

## /

The entry point redirects according to the current session.

- [ ] An anonymous visitor is redirected to `/auth`; a signed-in user is redirected to `/lists`.
- [ ] Session state survives a reload, and signing out prevents later access to protected pages.

## /auth

First Page users see.
Login / Sign Up page.

- [ ] New Users, both password fields must match.
- [ ] Sign in with valid credentials and reach `/lists`; reject missing or invalid credentials.
- [ ] Sign up with a valid email, password and display name; verify the new account and its profile. Exercise duplicate signup.
- [ ] Require a nonblank display name of at most 100 characters, email and password; check whitespace and boundary values.
- [ ] Check password visibility controls and validation for password and confirmation. Also test a direct signup submission with mismatched confirmation: the current server action does not check it.
- [ ] With email confirmation disabled, signup creates a session and opens `/lists`.
- [ ] With email confirmation enabled, show confirmation instructions and require confirmation before sign-in.
- [ ] Display the password-updated message after recovery and handle backend/auth errors without reporting success.
- [ ] A signed-in user visiting `/auth` is redirected to `/lists`.
- [ ] Open an invitation while signed out, sign in or sign up, and check whether the intended invitation is preserved. The invitation loader supplies `redirectTo`, but the current auth actions redirect to `/lists`; track this as a possible flow gap.

## /auth/callback

Email confirmation callback.

- [ ] Follow a valid confirmation link in the signup browser, return to `/auth`, and sign in successfully.
- [ ] Missing, invalid, expired or reused codes show an error rather than creating a usable session.
- [ ] Verify confirmation signs out the temporary session; report exchange or sign-out failures.

## /auth/forgot-password

Request a password recovery email.

- [ ] Open the page from sign-in, submit a valid email, and show the same non-enumerating success message for known and unknown accounts.
- [ ] Require an email, handle invalid input and delivery errors, and allow navigation back to sign-in.
- [ ] Open the actual local recovery email and follow its link using the configured test origin.

## /auth/reset-password

Verify a recovery link and set a new password.

- [ ] Follow the default PKCE link in the same browser and device; remove the code from the URL after verification.
- [ ] If the optional token-hash email template is configured, confirm a valid link in a different browser and remove the token from the URL after verification.
- [ ] Handle missing, invalid, expired and reused links, failed verification, and expired sessions; offer a way to request a new link.
- [ ] Require and match the new password and confirmation; test password visibility and backend password-policy errors.
- [ ] A successful reset signs out, returns to `/auth` with confirmation, rejects the old password and accepts the new one.
- [ ] Verify recovery responses use the intended referrer policy and reject cross-origin form submissions.

## /account

Account information and account actions for a signed-in user.

- [ ] Anonymous visitors are redirected to `/auth`; show the signed-in account information.
- [ ] Show the email, disabled "Upload picture (Coming soon)" control and Back to Lists link.
- [ ] Require the deletion-confirmation checkbox before deleting; leave it unchecked and verify no account data changes.
- [ ] Confirm account deletion using a disposable test account.
- [ ] After deletion, verify the session is cleared, login fails, owned lists and their active and deleted tasks are removed, and memberships on other users' lists are removed.
- [ ] Surface account deletion failures; do not claim deletion succeeded when the server could not delete the account.

## /lists

Dashboard for lists owned by or shared with the user.

- [ ] Redirect anonymous visitors to `/auth`; show only the user's owned and shared lists, with the correct ownership indicators.
- [ ] Show the empty state for a user with no lists and navigate to account and individual lists.
- [ ] Sign out from the dashboard and verify protected pages cannot be accessed using the old session.
- [ ] Create a list with a valid name, including leading/trailing whitespace; verify the trimmed name and ownership persist after reload.
- [ ] Reject empty and whitespace-only names; exercise the 120-character database limit and failure feedback.
- [ ] Delete an owned list, including cancellation and confirmation; verify its active tasks, deleted tasks, memberships and invitations are no longer accessible.
- [ ] A shared-list member cannot delete the owner's list; another user cannot see or access it.
- [ ] Exercise loading/submission/error states and repeated submissions without creating unintended duplicate lists. List-creation errors are visible; deletion errors are currently logged only.

## /lists/[id]

Tasks, trash, list sharing and membership for one list.

- [ ] Redirect anonymous visitors to `/auth`; show the correct list, task counts, members and ownership state for an owner and member.
- [ ] Handle nonexistent, malformed and inaccessible list IDs without revealing another user's data.
- [ ] Navigate back to the dashboard and verify list state survives reload.
- [ ] Add a task, trim surrounding whitespace, show it in the active list, and persist it after reload.
- [ ] Reject empty and whitespace-only task titles; exercise the 500-character database limit and failed submissions.
- [ ] Mark an active task complete and incomplete; verify counts, visual state and persistence for both owner and member.
- [ ] Expand and collapse the Completed and Removed sections; verify their counts and empty states.
- [ ] Delete active and completed tasks and verify they move to trash rather than disappear permanently.
- [ ] Restore a deleted task within 14 days; verify its title and completion state, active count and persistence.
- [ ] Test the 14-day restore boundary with controlled timestamps: expired tasks cannot be restored, and the scheduled purge eventually removes them.
- [ ] Verify active, deleted and empty states, including repeated delete/restore attempts and tasks belonging to a different list.
- [ ] Confirm an owner and a member can add, complete, delete and restore tasks; an outsider cannot.
- [ ] Open and close the members and invite panels; verify they are mutually exclusive and show the owner and shared members with correct permissions.
- [ ] As owner, generate and copy a usable seven-day invitation link and accept it in another user context; check clipboard permission failures and repeated actions.
- [ ] As owner, remove a member, including cancellation if offered; verify the removed user loses access after reload.
- [ ] As a member, leave a shared list, including cancellation if offered; verify it disappears and access is revoked.
- [ ] Members cannot generate owner-only invitations, remove other members or delete the list; owner cannot accidentally leave their own list through the UI.
- [ ] Exercise task loading, failed requests, status announcements and retry paths, including a refresh failure after a successful mutation. Clipboard, remove-member and leave failures are currently logged only.

## /invite/[token]

Preview and accept a shared-list invitation.

- [ ] An anonymous visitor is sent to sign-in with the invitation destination; test the complete sign-in/sign-up and return flow.
- [ ] A valid invitation displays the correct list name before acceptance.
- [ ] Accept as another user, reach the list, and verify membership and the shared dashboard entry after reload.
- [ ] Skip without joining or revoking the invitation; return to the dashboard.
- [ ] An existing member or owner opening a valid link goes directly to the list without duplicate membership.
- [ ] Test reusable invitations with multiple users, and invalid, expired, revoked and deleted-list invitations.
- [ ] If an invitation becomes invalid between preview and acceptance, show failure and do not grant access.

## /demo/playwright

Existing demo page, separate from the application flows.

- [ ] The "Playwright e2e test demo" heading renders; keep the existing heading smoke test. The separate demo-links component is not mounted here.

## API requests used by the pages

Use Playwright request contexts alongside browser interactions to check server-side access, not
just hidden buttons. Row-level security may make an inaccessible resource appear as not found.

- [ ] Anonymous requests to list, task, invitation and membership mutation endpoints are rejected.
- [ ] `POST /api/lists` validates names and creates a list owned by the authenticated user.
- [ ] `DELETE /api/lists/[id]` permits the owner only and rejects missing or inaccessible lists.
- [ ] `POST /api/lists/[id]/tasks` and `PATCH` / `DELETE /api/lists/[id]/tasks/[taskId]` enforce membership and list/task association.
- [ ] `POST /api/lists/[id]/tasks/[taskId]/restore` enforces membership, deletion state and the 14-day retention limit.
- [ ] `POST /api/lists/[id]/invite` is owner-only; test the default seven-day expiry, valid boundaries and rejection of nonnumeric, nonpositive and over-30-day expiry.
- [ ] `POST /api/invite/[token]` requires authentication and rejects invalid, expired and revoked invitations.
- [ ] `DELETE /api/lists/[id]/members/[userId]` is owner-only; `POST /api/lists/[id]/members/leave` cannot be used by an outsider to change membership.
- [ ] Exercise malformed input, missing resources and backend failures without cross-user data leakage or unintended changes.

## Across the site

- [ ] Check usable layouts at mobile and desktop widths, long names and titles, and no blocked or clipped primary controls.
- [ ] Navigate and operate forms, dialogs and actions with keyboard; verify accessible labels, focus and error announcements.
- [ ] Check the list-name field's accessible label, panel expanded state, clipboard feedback and invitation error announcements; these may need accessibility fixes.
- [ ] Check navigation, refresh, browser back/forward and session expiration without exposing protected content.
- [ ] Verify the page icon and web app manifest load; do not assume offline support or installability beyond what the app implements.