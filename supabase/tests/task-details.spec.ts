import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PUT as saveTaskHandler } from '../../src/routes/api/lists/[id]/tasks/[taskId]/+server';
import {
	POST as acquireLockHandler,
	PATCH as renewLockHandler,
	DELETE as releaseLockHandler
} from '../../src/routes/api/lists/[id]/tasks/[taskId]/lock/+server';

const url = process.env.SUPABASE_URL!;
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const password = `Test-${randomUUID()}-aA1!`;
const userIds: string[] = [];

type TestUser = { id: string; client: SupabaseClient };
type TaskFields = {
	task_title: string;
	task_body: string;
	task_priority: string;
	task_due_on: string | null;
	task_due_at: string | null;
};

const defaultFields: TaskFields = {
	task_title: 'Test task',
	task_body: '',
	task_priority: 'medium',
	task_due_on: null,
	task_due_at: null
};

let admin: SupabaseClient;
let owner: TestUser;
let member: TestUser;
let outsider: TestUser;
let anonymous: SupabaseClient;
let listId = '';
let taskId = '';

function client(key: string) {
	return createClient(url, key, {
		auth: { autoRefreshToken: false, persistSession: false }
	});
}

async function createUser(): Promise<TestUser> {
	const email = `task-details-${randomUUID()}@example.test`;
	const { data, error } = await admin.auth.admin.createUser({
		email,
		password,
		email_confirm: true,
		user_metadata: { display_name: 'Task details test' }
	});
	if (error || !data.user) throw error ?? new Error('Failed to create test user.');
	userIds.push(data.user.id);

	const userClient = client(publishableKey);
	const { error: signInError } = await userClient.auth.signInWithPassword({ email, password });
	if (signInError) throw signInError;
	return { id: data.user.id, client: userClient };
}

async function acquire(user: TestUser) {
	const result = await user.client.rpc('acquire_task_lock', {
		target_list_id: listId,
		target_task_id: taskId
	});
	expect(result.error).toBeNull();
	expect(result.data).toHaveLength(1);
	return result.data![0] as {
		status: 'acquired' | 'locked' | 'missing';
		lock_token: string | null;
		holder_id: string | null;
		expires_at: string | null;
	};
}

async function acquiredToken(user: TestUser) {
	const lock = await acquire(user);
	expect(lock.status).toBe('acquired');
	expect(lock.lock_token).toBeTruthy();
	return lock.lock_token!;
}

function save(user: TestUser, token: string, fields: Partial<TaskFields> = {}) {
	return user.client.rpc('save_task', {
		target_list_id: listId,
		target_task_id: taskId,
		target_token: token,
		...defaultFields,
		...fields
	});
}

async function getTask() {
	const result = await owner.client.from('tasks').select('*').eq('id', taskId).single();
	expect(result.error).toBeNull();
	return result.data!;
}

async function expireLock() {
	const result = await admin
		.from('task_edit_locks')
		.update({ expires_at: '2000-01-01T00:00:00Z' })
		.eq('task_id', taskId)
		.select('task_id');
	expect(result.error).toBeNull();
	expect(result.data).toHaveLength(1);
}

beforeAll(async () => {
	if (!url || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) {
		throw new Error('Task details tests require local Supabase.');
	}
	if (!publishableKey || !serviceKey) throw new Error('Local Supabase keys are required.');

	admin = client(serviceKey);
	anonymous = client(publishableKey);
	owner = await createUser();
	member = await createUser();
	outsider = await createUser();
});

beforeEach(async () => {
	const list = await owner.client
		.from('lists')
		.insert({ name: 'Task details test', owner_id: owner.id })
		.select('id')
		.single();
	if (list.error || !list.data) throw list.error ?? new Error('Failed to create test list.');
	listId = list.data.id;

	const membership = await admin
		.from('list_members')
		.insert({ list_id: listId, user_id: member.id });
	if (membership.error) throw membership.error;

	const task = await member.client
		.from('tasks')
		.insert({ list_id: listId, title: defaultFields.task_title })
		.select('id')
		.single();
	if (task.error || !task.data) throw task.error ?? new Error('Failed to create test task.');
	taskId = task.data.id;
});

afterEach(async () => {
	if (!listId) return;
	const { error } = await admin.from('lists').delete().eq('id', listId);
	listId = '';
	taskId = '';
	if (error) throw error;
});

afterAll(async () => {
	for (const id of userIds) {
		const { error } = await admin.auth.admin.deleteUser(id);
		if (error) throw error;
	}
});

describe('task details', () => {
	it('defaults new tasks and records the creator', async () => {
		expect(await getTask()).toMatchObject({
			body: '',
			has_body: false,
			priority: 'medium',
			due_on: null,
			due_at: null,
			created_by: member.id,
			edited_by: null,
			edited_at: null
		});
	});

	it('tracks detail edits but not no-op saves, completion, removal or restoration', async () => {
		const edits: TaskFields[] = [
			{ ...defaultFields, task_title: 'Changed title' },
			{ ...defaultFields, task_title: 'Changed title', task_body: '**Notes**' },
			{
				...defaultFields,
				task_title: 'Changed title',
				task_body: '**Notes**',
				task_priority: 'high'
			},
			{
				...defaultFields,
				task_title: 'Changed title',
				task_body: '**Notes**',
				task_priority: 'high',
				task_due_on: '2027-01-04'
			},
			{
				...defaultFields,
				task_title: 'Changed title',
				task_body: '**Notes**',
				task_priority: 'high',
				task_due_at: '2027-01-04T18:30:00Z'
			}
		];

		let previousEditedAt: string | null = null;
		for (const [index, fields] of edits.entries()) {
			const editor = index % 2 === 0 ? owner : member;
			const token = await acquiredToken(editor);
			const result = await save(editor, token, fields);
			expect(result.error).toBeNull();
			expect(result.data).toBe('saved');
			const task = await getTask();
			expect(task).toMatchObject({
				title: fields.task_title,
				body: fields.task_body,
				has_body: fields.task_body !== '',
				priority: fields.task_priority,
				due_on: fields.task_due_on,
				edited_by: editor.id
			});
			expect(task.edited_at).toBeTruthy();
			expect(task.edited_at).not.toBe(previousEditedAt);
			previousEditedAt = task.edited_at;
			expect(task.due_at ? new Date(task.due_at).toISOString() : null).toBe(
				fields.task_due_at ? new Date(fields.task_due_at).toISOString() : null
			);
		}

		const edited = await getTask();
		const token = await acquiredToken(member);
		expect((await save(member, token, edits[edits.length - 1])).data).toBe('saved');
		const completed = await member.client
			.from('tasks')
			.update({ is_complete: true })
			.eq('id', taskId);
		expect(completed.error).toBeNull();

		for (const deleted of [true, false]) {
			const result = await member.client.rpc('set_task_deleted', {
				target_list_id: listId,
				target_task_id: taskId,
				target_deleted: deleted
			});
			expect(result.error).toBeNull();
			expect(result.data).toBe(true);
		}
		expect(await getTask()).toMatchObject({
			edited_by: edited.edited_by,
			edited_at: edited.edited_at,
			is_complete: true
		});
	});

	it('rejects invalid detail values and preserves the lock and draft on failure', async () => {
		const token = await acquiredToken(owner);
		for (const fields of [
			{ task_body: 'x'.repeat(10001) },
			{ task_priority: 'urgent' },
			{ task_due_on: '2027-01-04', task_due_at: '2027-01-04T18:30:00Z' }
		]) {
			expect((await save(owner, token, fields)).error).not.toBeNull();
		}
		expect(await getTask()).toMatchObject({ body: '', priority: 'medium', due_on: null });
		const valid = await save(owner, token, { task_body: 'x'.repeat(10000) });
		expect(valid.error).toBeNull();
		expect(valid.data).toBe('saved');
		expect((await getTask()).has_body).toBe(true);
	});

	it('prevents clients from bypassing the lock or spoofing creator and editor fields', async () => {
		for (const update of [
			{ title: 'Bypass' },
			{ body: 'Bypass' },
			{ priority: 'high' },
			{ due_on: '2027-01-04' },
			{ due_at: '2027-01-04T18:30:00Z' },
			{ created_by: owner.id },
			{ edited_by: owner.id },
			{ edited_at: '2027-01-04T18:30:00Z' }
		]) {
			expect(
				(await owner.client.from('tasks').update(update).eq('id', taskId)).error
			).not.toBeNull();
		}
		expect(
			(
				await owner.client.from('tasks').insert({
					list_id: listId,
					title: 'Spoofed creator',
					created_by: member.id
				})
			).error
		).not.toBeNull();
		expect((await owner.client.from('task_edit_locks').select('*')).error).not.toBeNull();
		expect(await getTask()).toMatchObject({ created_by: member.id, edited_by: null, body: '' });
	});

	it('retains the task and clears person references when a member account is deleted', async () => {
		const temporaryMember = await createUser();
		expect(
			(await admin.from('list_members').insert({ list_id: listId, user_id: temporaryMember.id }))
				.error
		).toBeNull();
		const created = await temporaryMember.client
			.from('tasks')
			.insert({ list_id: listId, title: 'Retained task' })
			.select('id')
			.single();
		expect(created.error).toBeNull();
		taskId = created.data!.id;
		const token = await acquiredToken(temporaryMember);
		expect((await save(temporaryMember, token, { task_title: 'Edited task' })).data).toBe('saved');
		expect((await getTask()).edited_by).toBe(temporaryMember.id);

		const deleted = await admin.auth.admin.deleteUser(temporaryMember.id);
		expect(deleted.error).toBeNull();
		userIds.splice(userIds.indexOf(temporaryMember.id), 1);
		expect(await getTask()).toMatchObject({
			title: 'Edited task',
			created_by: null,
			edited_by: null
		});
		expect((await getTask()).edited_at).toBeTruthy();
	});
});

describe('task edit locks', () => {
	it('allows one holder, hides its token, and supports renewal and release', async () => {
		const token = await acquiredToken(owner);
		const blocked = await acquire(member);
		expect(blocked).toMatchObject({ status: 'locked', lock_token: null, holder_id: owner.id });
		const renew = await owner.client.rpc('renew_task_lock', {
			target_list_id: listId,
			target_task_id: taskId,
			target_token: token
		});

		expect(renew.error).toBeNull();
		expect(renew.data).toBe(true);
		const release = await owner.client.rpc('release_task_lock', {
			target_list_id: listId,
			target_task_id: taskId,
			target_token: token
		});
		expect(release.error).toBeNull();
		expect(release.data).toBe(true);
		expect((await acquire(member)).status).toBe('acquired');
	});

	it('invalidates an old token when the same user takes over', async () => {
		const oldToken = await acquiredToken(owner);
		const newToken = await acquiredToken(owner);
		expect(newToken).not.toBe(oldToken);
		expect((await save(owner, oldToken)).data).toBe('lock_lost');
		for (const name of ['renew_task_lock', 'release_task_lock']) {
			const result = await owner.client.rpc(name, {
				target_list_id: listId,
				target_task_id: taskId,
				target_token: oldToken
			});
			expect(result.error).toBeNull();
			expect(result.data).toBe(false);
		}
		expect((await save(owner, newToken)).data).toBe('saved');
	});

	it('allows an expired token to save until another user takes over', async () => {
		const first = await acquiredToken(owner);
		await expireLock();
		expect((await save(owner, first)).data).toBe('saved');

		const oldToken = await acquiredToken(owner);
		await expireLock();
		const newToken = await acquiredToken(member);
		expect((await save(owner, oldToken)).data).toBe('lock_lost');
		expect((await save(member, newToken)).data).toBe('saved');
	});

	it('allows only one simultaneous acquisition', async () => {
		const results = await Promise.all([acquire(owner), acquire(member)]);
		expect(results.filter((result) => result.status === 'acquired')).toHaveLength(1);
		const blocked = results.find((result) => result.status === 'locked');
		expect(blocked?.lock_token).toBeNull();
		expect(blocked?.holder_id).toBe(
			results.find((result) => result.status === 'acquired')?.holder_id
		);
	});

	it('serializes a same-user takeover against a save', async () => {
		const oldToken = await acquiredToken(owner);
		const [saveResult, takeover] = await Promise.all([
			save(owner, oldToken, { task_title: 'Saved before takeover' }),
			acquire(owner)
		]);
		expect(saveResult.error).toBeNull();
		expect(takeover.status).toBe('acquired');
		expect(['saved', 'lock_lost']).toContain(saveResult.data);
		expect((await getTask()).title).toBe(
			saveResult.data === 'saved' ? 'Saved before takeover' : defaultFields.task_title
		);
		expect((await save(owner, oldToken)).data).toBe('lock_lost');
	});

	it('serializes removal against saving and refuses edits on removed tasks', async () => {
		const token = await acquiredToken(owner);
		const [saved, removed] = await Promise.all([
			save(owner, token, { task_title: 'Saved before removal' }),
			member.client.rpc('set_task_deleted', {
				target_list_id: listId,
				target_task_id: taskId,
				target_deleted: true
			})
		]);
		expect(saved.error).toBeNull();
		expect(['saved', 'missing']).toContain(saved.data);
		expect(removed.error).toBeNull();
		expect(removed.data).toBe(true);
		expect((await getTask()).title).toBe(
			saved.data === 'saved' ? 'Saved before removal' : defaultFields.task_title
		);
		expect((await acquire(member)).status).toBe('missing');
		expect((await save(owner, token)).data).toBe('missing');
		for (const name of ['renew_task_lock', 'release_task_lock']) {
			const result = await owner.client.rpc(name, {
				target_list_id: listId,
				target_task_id: taskId,
				target_token: token
			});
			expect(result.error).toBeNull();
			expect(result.data).toBe(false);
		}
	});

	it('refuses outsiders and anonymous users access to tasks and lock functions', async () => {
		const token = await acquiredToken(owner);
		for (const userClient of [outsider.client, anonymous]) {
			const tasks = await userClient.from('tasks').select('id').eq('id', taskId);
			expect(tasks.error !== null || tasks.data?.length === 0).toBe(true);
			const update = await userClient
				.from('tasks')
				.update({ is_complete: true })
				.eq('id', taskId)
				.select('id');
			expect(update.error !== null || update.data?.length === 0).toBe(true);
			for (const name of ['acquire_task_lock', 'renew_task_lock', 'release_task_lock']) {
				const result = await userClient.rpc(name, {
					target_list_id: listId,
					target_task_id: taskId,
					...(name === 'acquire_task_lock' ? {} : { target_token: token })
				});
				expect(result.error).not.toBeNull();
			}
			expect(
				(
					await userClient.rpc('save_task', {
						target_list_id: listId,
						target_task_id: taskId,
						target_token: token,
						...defaultFields
					})
				).error
			).not.toBeNull();
		}
		expect((await getTask()).is_complete).toBe(false);
	});
});

describe('task detail API', () => {
	it('validates input, enforces membership and rejects replaced locks', async () => {
		const token = await acquiredToken(owner);
		const payload = {
			title: 'Updated',
			body: '**Notes**',
			priority: 'high',
			due_on: '2027-01-04',
			due_at: null,
			lock_token: token
		};
		const saveRequest = (user: TestUser, data: unknown) =>
			saveTaskHandler({
				params: { id: listId, taskId },
				locals: { supabase: user.client },
				request: new Request('http://localhost', {
					method: 'PUT',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(data)
				})
			} as Parameters<typeof saveTaskHandler>[0]);

		await expect(saveRequest(owner, { ...payload, due_on: '2027-02-30' })).rejects.toMatchObject({
			status: 400
		});
		await expect(saveRequest(outsider, payload)).rejects.toMatchObject({ status: 403 });
		const replacement = await acquiredToken(owner);
		await expect(saveRequest(owner, payload)).rejects.toMatchObject({ status: 409 });
		const response = await saveRequest(owner, { ...payload, lock_token: replacement });
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ success: true });
		expect(await getTask()).toMatchObject({
			title: 'Updated',
			body: '**Notes**',
			priority: 'high',
			due_on: '2027-01-04'
		});
	});

	it('returns a locked response without exposing the holder token', async () => {
		const token = await acquiredToken(owner);
		const response = await acquireLockHandler({
			params: { id: listId, taskId },
			locals: { supabase: member.client }
		} as Parameters<typeof acquireLockHandler>[0]);
		expect(response.status).toBe(409);
		const body = await response.json();
		expect(body).toMatchObject({
			message: 'Task is being edited',
			holderName: 'Task details test'
		});
		expect(JSON.stringify(body)).not.toContain(token);
	});

	it('validates lock tokens and reports replaced or released locks', async () => {
		const token = await acquiredToken(owner);
		const event = (method: 'PATCH' | 'DELETE', body: unknown) =>
			({
				params: { id: listId, taskId },
				locals: { supabase: owner.client },
				request: new Request('http://localhost', {
					method,
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(body)
				})
			}) as Parameters<typeof renewLockHandler>[0];

		await expect(renewLockHandler(event('PATCH', { token: 'bad' }))).rejects.toMatchObject({
			status: 400
		});
		await expect(renewLockHandler(event('PATCH', { token: randomUUID() }))).rejects.toMatchObject({
			status: 409
		});
		const renewed = await renewLockHandler(event('PATCH', { token }));
		expect(renewed.status).toBe(200);
		const released = await releaseLockHandler(event('DELETE', { token }));
		expect(released.status).toBe(200);
		await expect(releaseLockHandler(event('DELETE', { token }))).rejects.toMatchObject({
			status: 409
		});
	});
});
