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

-- Existing tasks have no recorded creator.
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

create table public.task_edit_locks (
	task_id uuid primary key references public.tasks (id) on delete cascade,
	user_id uuid not null references public.profiles (id) on delete cascade,
	token uuid not null default gen_random_uuid(),
	expires_at timestamptz not null
);

alter table public.task_edit_locks enable row level security;
revoke all on public.task_edit_locks from public, anon, authenticated;

-- Completion remains directly writable; task content requires save_task.
revoke update (title) on public.tasks from authenticated;

create function public.acquire_task_lock(target_list_id uuid, target_task_id uuid)
returns table (status text, lock_token uuid, holder_id uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
	caller_id uuid := (select auth.uid());
	acquired_token uuid;
	acquired_expires_at timestamptz;
	lock_now timestamptz;
begin
	if caller_id is null or not public.is_list_member(target_list_id) then
		raise exception 'Access denied' using errcode = '42501';
	end if;

	-- All lock operations take the task row first, serializing them with removal.
	perform 1
	from public.tasks as task
	where task.id = target_task_id and task.list_id = target_list_id and not task.deleted
	for update;

	if not found then
		return query select 'missing'::text, null::uuid, null::uuid, null::timestamptz;
		return;
	end if;

	lock_now := clock_timestamp();
	insert into public.task_edit_locks as current_lock (task_id, user_id, token, expires_at)
	values (target_task_id, caller_id, gen_random_uuid(), lock_now + interval '2 minutes')
	on conflict (task_id) do update
	set user_id = excluded.user_id,
		token = excluded.token,
		expires_at = excluded.expires_at
	where current_lock.expires_at <= lock_now or current_lock.user_id = caller_id
	returning current_lock.token, current_lock.expires_at
	into acquired_token, acquired_expires_at;

	if found then
		return query select 'acquired'::text, acquired_token, caller_id, acquired_expires_at;
	else
		return query
		select 'locked'::text, null::uuid, current_lock.user_id, current_lock.expires_at
		from public.task_edit_locks as current_lock
		where current_lock.task_id = target_task_id;
	end if;
end;
$$;

create function public.renew_task_lock(
	target_list_id uuid,
	target_task_id uuid,
	target_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
	caller_id uuid := (select auth.uid());
begin
	if caller_id is null or not public.is_list_member(target_list_id) then
		raise exception 'Access denied' using errcode = '42501';
	end if;

	perform 1
	from public.tasks as task
	where task.id = target_task_id and task.list_id = target_list_id and not task.deleted
	for update;

	if not found then
		return false;
	end if;

	update public.task_edit_locks as current_lock
	set expires_at = clock_timestamp() + interval '2 minutes'
	where current_lock.task_id = target_task_id
		and current_lock.user_id = caller_id
		and current_lock.token = target_token;

	return found;
end;
$$;

create function public.release_task_lock(
	target_list_id uuid,
	target_task_id uuid,
	target_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
	caller_id uuid := (select auth.uid());
begin
	if caller_id is null or not public.is_list_member(target_list_id) then
		raise exception 'Access denied' using errcode = '42501';
	end if;

	perform 1
	from public.tasks as task
	where task.id = target_task_id and task.list_id = target_list_id and not task.deleted
	for update;

	if not found then
		return false;
	end if;

	delete from public.task_edit_locks as current_lock
	where current_lock.task_id = target_task_id
		and current_lock.user_id = caller_id
		and current_lock.token = target_token;

	return found;
end;
$$;

create function public.save_task(
	target_list_id uuid,
	target_task_id uuid,
	target_token uuid,
	task_title text,
	task_body text,
	task_priority public.task_priority,
	task_due_on date,
	task_due_at timestamptz
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
	caller_id uuid := (select auth.uid());
begin
	if caller_id is null or not public.is_list_member(target_list_id) then
		raise exception 'Access denied' using errcode = '42501';
	end if;

	perform 1
	from public.tasks as task
	where task.id = target_task_id and task.list_id = target_list_id and not task.deleted
	for update;

	if not found then
		return 'missing';
	end if;

	perform 1
	from public.task_edit_locks as current_lock
	where current_lock.task_id = target_task_id
		and current_lock.user_id = caller_id
		and current_lock.token = target_token
	for update;

	if not found then
		return 'lock_lost';
	end if;

	update public.tasks as task
	set title = task_title,
		body = task_body,
		priority = task_priority,
		due_on = task_due_on,
		due_at = task_due_at
	where task.id = target_task_id;

	delete from public.task_edit_locks as current_lock
	where current_lock.task_id = target_task_id;

	return 'saved';
end;
$$;

revoke all on function public.acquire_task_lock(uuid, uuid) from public, anon, authenticated;
revoke all on function public.renew_task_lock(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.release_task_lock(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.save_task(uuid, uuid, uuid, text, text, public.task_priority, date, timestamptz)
	from public, anon, authenticated;

grant execute on function public.acquire_task_lock(uuid, uuid) to authenticated;
grant execute on function public.renew_task_lock(uuid, uuid, uuid) to authenticated;
grant execute on function public.release_task_lock(uuid, uuid, uuid) to authenticated;
grant execute on function public.save_task(uuid, uuid, uuid, text, text, public.task_priority, date, timestamptz)
	to authenticated;
