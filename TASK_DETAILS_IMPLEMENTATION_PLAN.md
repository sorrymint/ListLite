# Task details implementation plan

## Goal

Let list members give a task a Markdown body, a due date (with an optional
time), and a priority, and show who created it and who last edited it.

## Decisions

| Topic       | Decision                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------ |
| Editing     | Expand the existing `/lists/[id]/tasks/[taskId]/edit` page.                                |
| Priority    | `low`, `medium`, `high`. Default `medium`.                                                 |
| Due date    | Date, with optional time. Time should always be in the viewers correct time zone.          |
| Last edited | Changes only for title, body, priority, or due date. Not for complete, remove, or restore. |
| People      | Anyone who is no longer in the list shows as "Former member" with the placeholder picture. |
| Old tasks   | No creator was recorded, so show "Unknown". Do not guess.                                  |
| Body limit  | 10,000 characters.                                                                         |

Out of scope:

- sorting or filtering by due date or priority,
- setting details from the quick-add box,
- reminders, assignees, starred tasks, images or uploads in the body, and encryption.

## UI mock-up

### Edit page

```text
┌──────────────────────────────────────────────────────────┐
│ Edit Task                        Back to list   [ Save ] │
├──────────────────────────────────────────────────────────┤
│ Task Title                                               │
│ [ Pick a place for lunch                               ] │
│                                                          │
│ Priority               Due date          Time (optional) │
│ ( Low |●Medium| High ) [ 2027-01-04 📅 ] [ 12:30 PM 🕒 ] │
│                                                  Clear   │
│                                                          │
│ Description                           [ Write ][ Preview]│
│ ┌──────────────────────────────────────────────────────┐ │
│ │ ## Options                                           │ │
│ │ - [Taco place](https://example.com)                  │ │
│ │ - **Noodle bar**                                     │ │
│ └──────────────────────────────────────────────────────┘ │
│ Markdown supported                          84 / 10,000  │
│                                                          │
│ ──────────────────────────────────────────────────────── │
│ (AR) Created by Alex Rivera      · Dec 30, 2026, 2:14 PM │
│ (SC) Last edited by Sam Chen     · Jan 2, 2027, 9:03 AM  │
└──────────────────────────────────────────────────────────┘
```

- On narrow screens, priority, date, and time stack into one column.
- **Preview** replaces the textarea with rendered Markdown. An empty body shows
  "Nothing to preview."
- A task never edited shows "Not edited yet".


### List rows

```text
┌──────────────────────────────────────────────────────────┐
│ [ ] Pick a place for lunch                        Remove │
│     [High]  📅 Jan 4, 12:30 PM  ≡                        │
├──────────────────────────────────────────────────────────┤
│ [ ] Return library books                          Remove │
│     [Low]  ⚠ Overdue · Dec 28                            │
└──────────────────────────────────────────────────────────┘
```

- `medium` shows no badge.
- `≡` means the task has a description (with screen-reader text).
- Overdue uses red **and** the word "Overdue". Completed tasks are never overdue.

### Task locked

Only one person can be in a task's edit page at a time. Anyone else who opens
it stays on `/lists/[id]` and sees this popup:

```text
┌────────────────────────────────────┐
│ Task is being edited               │
│ Sam Chen is editing this task.     │
│ Try again in a moment.      [ OK ] │
└────────────────────────────────────┘
```

- A lock is released on save or on leaving the page, and expires 2 minutes after
  the edit page stops renewing it (it renews every 30 seconds).
- The same user opening the task again takes over their own lock.
- Others can still complete or remove a locked task. _Assumption._
- If the lock was lost (for example, after a laptop slept and someone else
  edited), saving is refused and the typed text stays on screen to copy.

## Database changes

**One migration:** `supabase/migrations/20261231000000_task_details.sql`. It has
been applied and tested locally; it has not been applied remotely. The SQL
below illustrates the schema; the migration file is authoritative.

Every item on screen must have a home before the migration is written:

| On screen            | Stored as                     |
| -------------------- | ----------------------------- |
| Description, `≡`     | `body`, `has_body`            |
| Priority             | `priority`                    |
| Date without a time  | `due_on`                      |
| Date with a time     | `due_at`                      |
| Created by and when  | `created_by`, `created_at`    |
| Last edited by, when | `edited_by`, `edited_at`      |
| Locked popup         | `task_edit_locks`             |

`due_at` is an exact moment, shown in each viewer's time zone. `due_on` is a
calendar date and reads the same everywhere. A task has at most one of them.

```sql
create type public.task_priority as enum ('low', 'medium', 'high');

alter table public.tasks
	add column body text not null default ''
		check (char_length(body) <= 10000),
	add column has_body boolean generated always as (body <> '') stored,
	add column priority public.task_priority not null default 'medium',
	add column due_on date,
	add column due_at timestamptz,
	add column created_by uuid references public.profiles (id) on delete set null,
	add column edited_by uuid references public.profiles (id) on delete set null,
	add column edited_at timestamptz,
	add constraint tasks_one_due_value check (num_nonnulls(due_on, due_at) <= 1);

-- Set after adding the column so existing rows stay null.
alter table public.tasks alter column created_by set default auth.uid();

create index tasks_created_by_idx on public.tasks (created_by);
create index tasks_edited_by_idx on public.tasks (edited_by);

create function public.set_task_edited()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	new.edited_at = now();
	new.edited_by = (select auth.uid());
	return new;
end;
$$;

create trigger tasks_set_edited
before update on public.tasks
for each row
when (
	(old.title, old.body, old.priority, old.due_on, old.due_at)
	is distinct from
	(new.title, new.body, new.priority, new.due_on, new.due_at)
)
execute function public.set_task_edited();

revoke all on function public.set_task_edited() from public, anon, authenticated;

-- Edit locks live outside tasks so renewing one does not change updated_at.
create table public.task_edit_locks (
	task_id uuid primary key references public.tasks (id) on delete cascade,
	user_id uuid not null references public.profiles (id) on delete cascade,
	token uuid not null default gen_random_uuid(),
	expires_at timestamptz not null
);

-- No policies or grants: clients use the functions below.
alter table public.task_edit_locks enable row level security;
revoke all on public.task_edit_locks from public, anon, authenticated;

-- Content can now only be changed through save_task, which requires the lock.
revoke update (title) on public.tasks from authenticated;
```

The same migration adds these `security definer` functions. Each checks that the
caller is a list member and the task is active and in that list.

| Function            | Result                                                                  |
| ------------------- | ----------------------------------------------------------------------- |
| `acquire_task_lock` | A token, or the current holder. Takes free, expired, or own locks only. |
| `renew_task_lock`   | Extends the lock by 2 minutes if the token still matches.               |
| `release_task_lock` | Deletes the lock if the token matches.                                  |
| `save_task`         | Takes the token and all editable fields: saved, lock lost, or missing.  |

- `acquire_task_lock` uses one `insert ... on conflict ... do update`, so two
  people cannot both win.
- An expired lock nobody else has taken can still be used to save.
- Clients get no write access to `created_by`, `edited_by`, or `edited_at`, so
  they cannot be spoofed.
- No insert grant is needed: quick-add still sends only the title.
- `updated_at` keeps its current meaning (any row change). The UI uses
  `edited_at`.
- Also set `created_by` for the sample tasks in `supabase/seed.sql`.

### Migration implementation checklist

- [ ] Add the columns, defaults, constraints, indexes, and edit trigger above.
      Verify existing tasks keep `created_by = null`; new authenticated inserts
      use the caller as creator. Keep date-only and timestamp values mutually
      exclusive.
- [x] Add the lock table and the four functions in the same migration. Use
      `security definer` with an empty `search_path`, fully qualified object
      names, explicit membership and active-task checks, and execute grants
      only for authenticated users. Do not expose a holder's lock token to
      another user.
- [x] Serialize lock acquisition and saving for a task. `save_task` must check
      the current user and token, update the task, and release the lock in one
      transaction, so takeover or removal cannot make a stale save succeed.
      A same-user takeover must issue a new token. An expired token still works
      if no one has taken over.
- [x] Revoke the existing authenticated `title` update grant while retaining
      `is_complete` updates and the existing remove/restore functions. Verify
      effective privileges, not just individual grant statements.
- [ ] Update the local seed and add database tests, including migration of
      existing rows, permissions, simultaneous acquisition, takeover versus
      save, removal versus save, and existing soft-delete behavior.
- [x] Apply and test locally first. Do not apply remotely until the replacement
      API and UI are ready for a coordinated release.

## Server changes

- `src/lib/task-details.ts` (new, shared by client and server): priority values,
  body limit, input validation, due formatting, and `isOverdue(task, now)`.
- `src/lib/server/list-members.ts` (new): move the member, profile, and avatar
  loading out of the list page load so the edit page can use it too.
- `PUT /api/lists/[id]/tasks/[taskId]` (new): validate the lock token and all
  editable fields, then call `save_task`. Return 400 for bad values, 409 if the
  lock was lost, 404 if the task is gone.
- `PATCH` on the same route now only changes `is_complete`.
- `.../tasks/[taskId]/lock` (new): `POST` acquires (409 with the holder if
  taken), `PATCH` renews, `DELETE` releases.
- Do not acquire a lock in `load`: SvelteKit can preload a page on hover.
  Acquire when the link is clicked, and again when the edit page mounts so
  direct visits are covered. Carry the acquired token into the page or otherwise
  coordinate the two steps so the mount does not invalidate its own lock.
- Edit page load: select the new columns and load members.
- List page load: select `priority`, `due_on`, `due_at`, `has_body` for active
  and removed tasks. Do not load every body.

## UI features

- Edit title, priority, due date and time, and description; save them together.
- Time input is disabled until a date is chosen.
- Write / Preview toggle with a character counter.
- Unsaved-change warning covers every field.
- Ctrl/Cmd + Enter saves from the description.
- Failed saves, including a lost lock, keep the draft.
- "Task is being edited" popup on the list page.
- Creator and last editor with picture, name, and time.
- Priority, due, overdue, and description indicators on list rows.

### Markdown safety

Add `markdown-it` (and `@types/markdown-it`). The existing `mdsvex` compiles
files at build time and must not be used for user text.

- `html: false`, so raw HTML is shown as text.
- Keep the built-in blocking of `javascript:` and similar links.
- Disable images, so a task cannot load a tracking pixel.
- Links open in a new tab with `rel="noopener noreferrer"`.
- Style output with the `prose` class (typography plugin is already enabled).
- Store raw Markdown and render it in the component, never save HTML. This also
  leaves room for the planned client-side encryption.

## Svelte features

| Feature                       | Use                                                       |
| ----------------------------- | --------------------------------------------------------- |
| `$props`, typed `PageData`    | Task and members from `load`.                             |
| Writable `$derived`           | Editable drafts that reset when `data` reloads.           |
| `$derived` / `$derived.by`    | Changed fields, `hasChanges`, counter, rendered Markdown. |
| `$state`                      | Active tab, saving, errors, lock popup.                   |
| `$effect`                     | Browser clock; renew the lock and release it on cleanup.  |
| `bind:value`, `bind:group`    | Inputs and the priority radio group.                      |
| `{#snippet}` / `{@render}`    | One task row for both active and completed lists.         |
| `{@html}`                     | Only for output of the safe Markdown renderer.            |
| `beforeNavigate`, `{@attach}` | Existing discard dialog.                                  |

Keep the current `load` + `fetch` API pattern. Remote functions are still
experimental, so do not adopt them here.

New components: `MarkdownView.svelte`, `MarkdownEditor.svelte`,
`PriorityPicker.svelte`, `DueDateFields.svelte`, `PersonStamp.svelte` (reuses
`Avatar.svelte`), and `TaskBadges.svelte`, all in `src/lib`.

Date pitfalls:

- The browser turns the entered local date and time into `due_at`, and back.
- `new Date('2027-01-04')` is UTC and can display the previous day. For
  `due_on`, parse the parts, or format with `timeZone: 'UTC'`.
- The server's time zone differs from the user's. Format times and overdue
  state only in the browser, to avoid hydration mismatches.
- A date with no time is overdue starting the next local day.

## Testing

Write each case at the lowest level that can prove it.

### Database: `supabase/tests/task-details.spec.ts`

- [x] New task has empty body, `medium`, no due date, `created_by` = caller, and
      null edit fields.
- [x] A member can update each new field; `edited_by` and `edited_at` are set.
- [x] Complete, remove, restore, and a no-op update leave the edit fields alone.
- [x] Clients cannot write `created_by`, `edited_by`, or `edited_at`.
- [x] Rejects a body over 10,000 characters, unknown priority, and both
      `due_on` and `due_at`.
- [x] Lock: a second user is refused; expiry, release, and own-lock takeover
      work; only one of two simultaneous requests wins.
- [x] `save_task` refuses a wrong or replaced token; direct title updates are
      denied.
- [x] Outsiders and anonymous users cannot read or update; removed tasks cannot
      be edited.
- [x] Deleting an account keeps its tasks and nulls the references.
- [x] `supabase/tests/soft_delete.sql` still passes.

### Unit and component: Vitest

- [ ] `task-details.spec.ts`: validation limits, invalid dates such as
      2027-02-30, date formatting in several time zones, overdue boundaries.
- [x] `MarkdownView.svelte.spec.ts`: basic formatting; script tags, event handlers,
      `javascript:` links, and images are neutralised.
- [x] `MarkdownEditor.svelte.spec.ts`: Write/Preview keeps text; counter.
- [x] `DueDateFields.svelte.spec.ts`: time disabled without date; Clear.
- [ ] `PersonStamp.svelte.spec.ts`: member, former member, unknown.

### End-to-end: `tests/e2e/task-details.e2e.ts`

- [x] Edit all fields, save, reload, and see them on the page and list row.
- [x] Clear the due date and time.
- [ ] A second member sees the creator and "last edited by" with pictures.
- [x] A removed member appears as "Former member".
- [x] While one session edits, a second gets the popup, including by direct URL.
      After leaving, it can enter.
- [x] A lost lock refuses the save and keeps the draft.
- [x] A timed due date shows correctly in two different time zones.
- [ ] Completing a task does not change "last edited".
- [x] Unsaved body triggers the discard dialog.
- [x] Overdue label, using Playwright's clock and a fixed time zone.
- [x] API returns 400 for bad values and 403 for outsiders.
- [ ] Keyboard-only editing and a 320px-wide layout.
- [ ] Existing list and API tests pass, with title-edit tests moved to the lock
      and `PUT` flow. The list suite includes an existing expected failure:
      a failed SvelteKit invalidation replaces the page with a 500 error.

### CI

`.github/workflows/playwright.yml` currently runs only the purge SQL and
Playwright. Add `npm run test:db` and `npm run test:unit -- --run`.

## Implementation order

UI first, then one migration, then connect them. Test each step as it is built.
Work on a feature branch and do not merge while the UI uses sample data.

### Phase 1: Full UI with sample data

1. [x] Replace edit-page sample values with persisted task details.
2. [x] Priority picker and due date fields.
3. [x] Markdown editor and safe preview.
4. [x] Creator and last-editor stamps.
5. [x] List row badges and locked popup.
6. [ ] Unit and component tests for the above.

The edit page now saves all task details through the lock-protected API.

### Checkpoint: approve the UI

- [ ] Try every screen on desktop and mobile, including empty, long, overdue,
      former-member, and locked states.
- [ ] Update the column table and SQL with anything that changed.

### Phase 2: Database

7. [ ] The single migration, seed update, and database tests (local only).
   Implementation and local tests are complete; an upgrade test with existing
   rows is still needed.

The edit-page design is approved. Remaining component and end-to-end coverage
is listed above.

### Phase 3: Connect and finish

8. [x] Server loads, `PUT`, and lock endpoints; remove the sample data.
9. [ ] Complete the remaining end-to-end coverage. CI runs database, unit, and
   Playwright tests.
10. [x] Update `IMPLEMENTATION.md`, `PROJECT_PLAN.md`, and `TESTING-PLAN.md`.

## Deployment

Use one strict migration and a coordinated application release. The migration
removes direct title updates, so title editing in the old app stops working once
it is applied; the replacement API and UI must be ready before remote deployment.
Database and application deployments are not atomic, so plan for a brief
interruption to title editing and verify the new flow immediately afterward.
Preview first, then apply as part of the coordinated release:

```sh
npx supabase db push --remote --dry-run
npx supabase db push --remote
```
