import { createHash, randomUUID } from 'node:crypto';
import type { APIRequestContext, Browser, BrowserContext, Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { test, expect } from './fixtures';

const origin = 'http://127.0.0.1:4173';
const url = (path: string) => `${origin}${path}`;
const missingId = '00000000-0000-4000-8000-000000000000';

test.use({ extraHTTPHeaders: { origin } });

const actorContexts = new Set<BrowserContext>();
test.afterEach(async () => {
	for (const context of actorContexts) await context.close();
	actorContexts.clear();
});

async function actor(
	browser: Browser,
	signIn: (page: Page) => Promise<void>
): Promise<APIRequestContext> {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: { origin } });
	actorContexts.add(context);
	const page = await context.newPage();
	await signIn(page);
	return context.request;
}

async function list(admin: SupabaseClient, ownerId: string, name = 'API test list') {
	const { data, error } = await admin
		.from('lists')
		.insert({ owner_id: ownerId, name })
		.select()
		.single();
	expect(error).toBeNull();
	return data!;
}

async function member(admin: SupabaseClient, listId: string, userId: string) {
	const { error } = await admin.from('list_members').insert({ list_id: listId, user_id: userId });
	expect(error).toBeNull();
}

async function task(admin: SupabaseClient, listId: string, fields: Record<string, unknown> = {}) {
	const { data, error } = await admin
		.from('tasks')
		.insert({ list_id: listId, title: 'Fixture task', ...fields })
		.select()
		.single();
	expect(error).toBeNull();
	return data!;
}

async function invitation(request: APIRequestContext, listId: string, data = {}) {
	const response = await request.post(url(`/api/lists/${listId}/invite`), { data });
	expect(response.status()).toBe(200);
	return (await response.json()) as { token: string; link: string };
}

test('anonymous mutations are rejected without changing data', async ({ browser, page, users }) => {
	const owner = await users.create('api-anonymous-owner');
	const l = await list(users.admin, owner.id);
	const t = await task(users.admin, l.id);
	const ownerRequest = await actor(browser, (p) => users.signIn(p, owner));
	const { token } = await invitation(ownerRequest, l.id);
	const requests = [
		() => page.request.post(url('/api/lists'), { data: { name: 'anonymous' } }),
		() => page.request.delete(url(`/api/lists/${l.id}`)),
		() => page.request.post(url(`/api/lists/${l.id}/tasks`), { data: { title: 'anonymous' } }),
		() =>
			page.request.patch(url(`/api/lists/${l.id}/tasks/${t.id}`), { data: { is_complete: true } }),
		() => page.request.put(url(`/api/lists/${l.id}/tasks/${t.id}`), { data: {} }),
		() => page.request.post(url(`/api/lists/${l.id}/tasks/${t.id}/lock`)),
		() => page.request.delete(url(`/api/lists/${l.id}/tasks/${t.id}`)),
		() => page.request.post(url(`/api/lists/${l.id}/tasks/${t.id}/restore`)),
		() => page.request.post(url(`/api/lists/${l.id}/invite`), { data: {} }),
		() => page.request.post(url(`/api/invite/${token}`)),
		() => page.request.delete(url(`/api/lists/${l.id}/members/${owner.id}`)),
		() => page.request.post(url(`/api/lists/${l.id}/members/leave`))
	];
	for (const send of requests) expect((await send()).status()).toBe(401);
	const { data: stored, error } = await users.admin
		.from('tasks')
		.select('*')
		.eq('id', t.id)
		.single();
	expect(error).toBeNull();
	expect(stored).toMatchObject({ title: 'Fixture task', is_complete: false, deleted: false });
});

test('list creation validates input, trims names and persists ownership', async ({
	page,
	users
}) => {
	const owner = await users.create('api-list-owner');
	await users.signIn(page, owner);
	for (const name of ['', '   ', null, 123]) {
		const response = await page.request.post(url('/api/lists'), { data: { name } });
		expect(response.status(), `invalid name ${String(name).slice(0, 20)}`).toBe(400);
	}
	for (const name of ['  Trimmed list  ', 'x'.repeat(120)]) {
		const response = await page.request.post(url('/api/lists'), { data: { name } });
		expect(response.status()).toBe(200);
		const created = await response.json();
		expect(created).toMatchObject({ name: name.trim(), owner_id: owner.id });
		const { data, error } = await users.admin
			.from('lists')
			.select('name,owner_id')
			.eq('id', created.id)
			.single();
		expect(error).toBeNull();
		expect(data).toEqual({ name: name.trim(), owner_id: owner.id });
	}
});

test('oversized list names and malformed JSON are rejected as client errors', async ({
	page,
	users
}) => {
	const owner = await users.create('api-invalid-list');
	await users.signIn(page, owner);
	const oversized = await page.request.post(url('/api/lists'), { data: { name: 'x'.repeat(121) } });
	expect.soft(oversized.status(), 'oversized list names must not become server errors').toBe(400);
	const malformed = await page.request.post(url('/api/lists'), {
		data: '{',
		headers: { 'content-type': 'application/json' }
	});
	expect.soft(malformed.status(), 'malformed JSON must not become a server error').toBe(400);
	const { data, error } = await users.admin.from('lists').select('id').eq('owner_id', owner.id);
	expect(error).toBeNull();
	expect(data).toHaveLength(0);
});

test('list deletion is owner-only and cascades isolated data', async ({ browser, page, users }) => {
	const owner = await users.create('api-delete-owner');
	const collaborator = await users.create('api-delete-member');
	const outsider = await users.create('api-delete-outsider');
	const l = await list(users.admin, owner.id);
	await member(users.admin, l.id, collaborator.id);
	const t = await task(users.admin, l.id);
	const trashed = await task(users.admin, l.id, {
		deleted: true,
		deleted_at: new Date().toISOString()
	});
	await users.signIn(page, owner);
	const collabRequest = await actor(browser, (p) => users.signIn(p, collaborator));
	const otherRequest = await actor(browser, (p) => users.signIn(p, outsider));
	const { token } = await invitation(page.request, l.id);
	expect((await collabRequest.delete(url(`/api/lists/${l.id}`))).status()).toBe(403);
	expect((await otherRequest.delete(url(`/api/lists/${l.id}`))).status()).toBe(404);
	expect((await page.request.delete(url(`/api/lists/${missingId}`))).status()).toBe(404);
	expect((await page.request.delete(url(`/api/lists/${l.id}`))).status()).toBe(200);
	const results = await Promise.all([
		users.admin.from('lists').select('id').eq('id', l.id),
		users.admin.from('tasks').select('id').eq('id', t.id),
		users.admin.from('tasks').select('id').eq('id', trashed.id),
		users.admin.from('list_members').select('list_id').eq('list_id', l.id),
		users.admin.from('invitations').select('list_id').eq('list_id', l.id)
	]);
	for (const { data, error } of results) {
		expect(error).toBeNull();
		expect(data).toHaveLength(0);
	}
	expect((await collabRequest.post(url(`/api/invite/${token}`))).status()).toBe(400);
});

test('task operations enforce membership and list association, with persistent soft deletion', async ({
	browser,
	page,
	users
}) => {
	const owner = await users.create('api-task-owner');
	const collaborator = await users.create('api-task-member');
	const outsider = await users.create('api-task-outsider');
	const l = await list(users.admin, owner.id);
	const otherList = await list(users.admin, owner.id, 'Other list');
	const otherTask = await task(users.admin, otherList.id);
	await member(users.admin, l.id, collaborator.id);
	await users.signIn(page, owner);
	const memberRequest = await actor(browser, (p) => users.signIn(p, collaborator));
	const outsiderRequest = await actor(browser, (p) => users.signIn(p, outsider));
	for (const title of ['', '  ', null, 1]) {
		expect(
			(await page.request.post(url(`/api/lists/${l.id}/tasks`), { data: { title } })).status()
		).toBe(400);
	}
	const create = await memberRequest.post(url(`/api/lists/${l.id}/tasks`), {
		data: { title: '  Shared task  ' }
	});
	expect(create.status()).toBe(200);
	const created = await create.json();
	expect(created).toMatchObject({ title: 'Shared task', list_id: l.id });
	expect(
		(
			await page.request.post(url(`/api/lists/${l.id}/tasks`), { data: { title: 'x'.repeat(500) } })
		).status()
	).toBe(200);
	const path = `/api/lists/${l.id}/tasks/${created.id}`;
	expect(
		(
			await outsiderRequest.post(url(`/api/lists/${l.id}/tasks`), { data: { title: 'no' } })
		).status()
	).toBe(403);
	expect((await outsiderRequest.patch(url(path), { data: { is_complete: true } })).status()).toBe(
		403
	);
	expect((await outsiderRequest.delete(url(path))).status()).toBe(403);
	expect((await outsiderRequest.post(url(`${path}/restore`))).status()).toBe(403);
	const mismatched = `/api/lists/${l.id}/tasks/${otherTask.id}`;
	expect(
		(await page.request.patch(url(mismatched), { data: { is_complete: true } })).status()
	).toBe(404);
	expect((await page.request.delete(url(mismatched))).status()).toBe(404);
	expect((await page.request.post(url(`${mismatched}/restore`))).status()).toBe(404);
	expect((await memberRequest.patch(url(path), { data: { is_complete: true } })).status()).toBe(
		200
	);
	expect((await memberRequest.delete(url(path))).status()).toBe(200);
	expect((await memberRequest.delete(url(path))).status()).toBe(404);
	expect((await page.request.patch(url(path), { data: { is_complete: false } })).status()).toBe(
		404
	);
	const { data: deleted, error } = await users.admin
		.from('tasks')
		.select('*')
		.eq('id', created.id)
		.single();
	expect(error).toBeNull();
	expect(deleted).toMatchObject({ deleted: true, is_complete: true });
	expect(deleted!.deleted_at).toBeTruthy();
	expect((await memberRequest.post(url(`${path}/restore`))).status()).toBe(200);
	expect((await page.request.post(url(`${path}/restore`))).status()).toBe(404);
	const { data: restored, error: restoreError } = await users.admin
		.from('tasks')
		.select('*')
		.eq('id', created.id)
		.single();
	expect(restoreError).toBeNull();
	expect(restored).toMatchObject({ deleted: false, deleted_at: null, is_complete: true });
	const { data: untouched } = await users.admin
		.from('tasks')
		.select('is_complete,deleted')
		.eq('id', otherTask.id)
		.single();
	expect(untouched).toEqual({ is_complete: false, deleted: false });
});

test('oversized task titles are rejected without creating a task', async ({ page, users }) => {
	const owner = await users.create('api-invalid-task');
	const l = await list(users.admin, owner.id);
	await users.signIn(page, owner);
	const response = await page.request.post(url(`/api/lists/${l.id}/tasks`), {
		data: { title: 'x'.repeat(501) }
	});
	expect.soft(response.status()).toBe(400);
	// If validation reaches the database, its constraint details must not be exposed.
	const body = await response.text();
	expect(body).not.toContain('tasks_title_check');
	expect(body).not.toContain('check constraint');
	const { data, error } = await users.admin.from('tasks').select('id').eq('list_id', l.id);
	expect(error).toBeNull();
	expect(data).toHaveLength(0);
});

test('inaccessible resources do not disclose or mutate another user’s data', async ({
	browser,
	users
}) => {
	const owner = await users.create('api-private-owner');
	const outsider = await users.create('api-private-outsider');
	const privateName = `private-list-${randomUUID()}`;
	const privateTitle = `private-task-${randomUUID()}`;
	const l = await list(users.admin, owner.id, privateName);
	const t = await task(users.admin, l.id, { title: privateTitle });
	const request = await actor(browser, (p) => users.signIn(p, outsider));
	const requests = [
		{ status: 404, send: () => request.get(url(`/lists/${l.id}`)) },
		{ status: 404, send: () => request.delete(url(`/api/lists/${l.id}`)) },
		{
			status: 403,
			send: () => request.post(url(`/api/lists/${l.id}/tasks`), { data: { title: 'no' } })
		},
		{
			status: 403,
			send: () =>
				request.patch(url(`/api/lists/${l.id}/tasks/${t.id}`), {
					data: { is_complete: true }
				})
		},
		{ status: 403, send: () => request.delete(url(`/api/lists/${l.id}/tasks/${t.id}`)) },
		{ status: 403, send: () => request.post(url(`/api/lists/${l.id}/tasks/${t.id}/restore`)) },
		{ status: 403, send: () => request.post(url(`/api/lists/${l.id}/invite`), { data: {} }) },
		{ status: 403, send: () => request.delete(url(`/api/lists/${l.id}/members/${owner.id}`)) },
		{ status: 403, send: () => request.post(url(`/api/lists/${l.id}/members/leave`)) }
	];
	for (const { status, send } of requests) {
		const response = await send();
		expect(response.status()).toBe(status);
		const body = await response.text();
		expect(body).not.toContain(privateName);
		expect(body).not.toContain(privateTitle);
		expect(body).not.toContain(owner.email);
	}
	const { data: storedList, error: listError } = await users.admin
		.from('lists')
		.select('name,owner_id')
		.eq('id', l.id)
		.single();
	expect(listError).toBeNull();
	expect(storedList).toEqual({ name: privateName, owner_id: owner.id });
	const { data: storedTasks, error: taskError } = await users.admin
		.from('tasks')
		.select('title,is_complete,deleted')
		.eq('list_id', l.id);
	expect(taskError).toBeNull();
	expect(storedTasks).toEqual([{ title: privateTitle, is_complete: false, deleted: false }]);
	for (const table of ['list_members', 'invitations']) {
		const { data, error } = await users.admin.from(table).select('list_id').eq('list_id', l.id);
		expect(error).toBeNull();
		expect(data).toHaveLength(0);
	}
});

test('malformed task updates and missing resources do not mutate other tasks', async ({
	page,
	users
}) => {
	const owner = await users.create('api-task-invalid-update');
	const l = await list(users.admin, owner.id);
	const t = await task(users.admin, l.id);
	await users.signIn(page, owner);
	const path = `/api/lists/${l.id}/tasks/${t.id}`;
	for (const is_complete of [null, 'yes', 42]) {
		const response = await page.request.patch(url(path), { data: { is_complete } });
		expect.soft(response.status(), 'non-boolean task state should be a client error').toBe(400);
	}
	for (const response of [
		await page.request.post(url(`/api/lists/${l.id}/tasks`), {
			data: '{',
			headers: { 'content-type': 'application/json' }
		}),
		await page.request.patch(url(path), {
			data: '{',
			headers: { 'content-type': 'application/json' }
		})
	]) {
		expect(response.status()).toBe(400);
	}
	expect(
		(
			await page.request.patch(url(`/api/lists/${l.id}/tasks/${missingId}`), {
				data: { is_complete: true }
			})
		).status()
	).toBe(404);
	expect((await page.request.delete(url(`/api/lists/${l.id}/tasks/${missingId}`))).status()).toBe(
		404
	);
	expect(
		(await page.request.post(url(`/api/lists/${l.id}/tasks/${missingId}/restore`))).status()
	).toBe(404);
	const invalidList = await page.request.post(url('/api/lists/not-a-uuid/tasks'), {
		data: { title: 'no' }
	});
	expect(invalidList.status()).toBeGreaterThanOrEqual(400);
	expect(invalidList.status()).toBeLessThan(500);
	const { data, error } = await users.admin
		.from('tasks')
		.select('is_complete,deleted')
		.eq('id', t.id)
		.single();
	expect(error).toBeNull();
	expect(data).toEqual({ is_complete: false, deleted: false });
	const { data: allTasks, error: allTasksError } = await users.admin
		.from('tasks')
		.select('id')
		.eq('list_id', l.id);
	expect(allTasksError).toBeNull();
	expect(allTasks).toEqual([{ id: t.id }]);
});

test('task details require a lock and enforce validation and list access', async ({
	browser,
	page,
	users
}) => {
	const owner = await users.create('title-owner');
	const collaborator = await users.create('title-member');
	const outsider = await users.create('title-outsider');
	const l = await list(users.admin, owner.id);
	const otherList = await list(users.admin, owner.id, 'Other list');
	const t = await task(users.admin, l.id);
	const otherTask = await task(users.admin, otherList.id);
	await member(users.admin, l.id, collaborator.id);
	await users.signIn(page, owner);
	const memberRequest = await actor(browser, (p) => users.signIn(p, collaborator));
	const outsiderRequest = await actor(browser, (p) => users.signIn(p, outsider));
	const path = `/api/lists/${l.id}/tasks/${t.id}`;
	const lock = await page.request.post(url(`${path}/lock`));
	expect(lock.status()).toBe(200);
	const { token } = await lock.json();
	const fields = {
		title: 'Updated task',
		body: 'Notes',
		priority: 'high',
		due_on: '2027-01-04',
		due_at: null,
		lock_token: token
	};
	for (const title of ['', '   ', null, 123, 'x'.repeat(501)]) {
		expect((await page.request.put(url(path), { data: { ...fields, title } })).status()).toBe(400);
	}
	for (const changes of [
		{ body: 'x'.repeat(10001) },
		{ priority: 'urgent' },
		{ due_on: '2027-02-30' },
		{ due_at: '2027-01-04T18:30:00Z' },
		{ lock_token: 'invalid' }
	]) {
		expect((await page.request.put(url(path), { data: { ...fields, ...changes } })).status()).toBe(
			400
		);
	}
	expect((await page.request.patch(url(path), { data: {} })).status()).toBe(400);
	expect((await page.request.patch(url(path), { data: { title: 'No' } })).status()).toBe(400);
	expect(
		(await page.request.patch(url(path), { data: { title: 'No', is_complete: 'yes' } })).status()
	).toBe(400);
	expect((await outsiderRequest.put(url(path), { data: fields })).status()).toBe(403);
	const blocked = await memberRequest.post(url(`${path}/lock`));
	expect(blocked.status()).toBe(409);
	expect(await blocked.json()).toMatchObject({ holderName: 'title-owner' });
	expect(
		(
			await page.request.put(url(`/api/lists/${l.id}/tasks/${otherTask.id}`), {
				data: fields
			})
		).status()
	).toBe(404);
	expect(
		(await page.request.put(url(path), { data: { ...fields, lock_token: randomUUID() } })).status()
	).toBe(409);
	const response = await page.request.put(url(path), {
		data: { ...fields, title: '  Updated task  ' }
	});
	expect(response.status()).toBe(200);
	expect(await response.json()).toEqual({ success: true });
	expect((await page.request.delete(url(path))).status()).toBe(200);
	expect((await page.request.put(url(path), { data: fields })).status()).toBe(404);
	const { data: stored, error } = await users.admin
		.from('tasks')
		.select('title, is_complete, body, priority, due_on')
		.eq('id', t.id)
		.single();
	expect(error).toBeNull();
	expect(stored).toEqual({
		title: 'Updated task',
		is_complete: false,
		body: 'Notes',
		priority: 'high',
		due_on: '2027-01-04'
	});
});

test('restore rejects expired tasks and accepts tasks just inside retention', async ({
	page,
	users
}) => {
	const owner = await users.create('api-retention-owner');
	const l = await list(users.admin, owner.id);
	await users.signIn(page, owner);
	const now = Date.now();
	const fresh = await task(users.admin, l.id, {
		deleted: true,
		deleted_at: new Date(now - 14 * 86400000 + 60000).toISOString()
	});
	const expired = await task(users.admin, l.id, {
		deleted: true,
		deleted_at: new Date(now - 14 * 86400000 - 60000).toISOString()
	});
	expect(
		(await page.request.post(url(`/api/lists/${l.id}/tasks/${fresh.id}/restore`))).status()
	).toBe(200);
	expect(
		(await page.request.post(url(`/api/lists/${l.id}/tasks/${expired.id}/restore`))).status()
	).toBe(404);
	const { data, error } = await users.admin
		.from('tasks')
		.select('deleted')
		.eq('id', fresh.id)
		.single();
	expect(error).toBeNull();
	expect(data?.deleted).toBe(false);
});

test('invitation expiry validation, sharing and invalidation', async ({ browser, page, users }) => {
	const owner = await users.create('api-invite-owner');
	const collaborator = await users.create('api-invite-member');
	const recipient = await users.create('api-invite-recipient');
	const outsider = await users.create('api-invite-invalid-recipient');
	const l = await list(users.admin, owner.id);
	await member(users.admin, l.id, collaborator.id);
	await users.signIn(page, owner);
	const memberRequest = await actor(browser, (p) => users.signIn(p, collaborator));
	const recipientRequest = await actor(browser, (p) => users.signIn(p, recipient));
	const outsiderRequest = await actor(browser, (p) => users.signIn(p, outsider));
	expect((await memberRequest.post(url(`/api/lists/${l.id}/invite`), { data: {} })).status()).toBe(
		403
	);
	expect(
		(await outsiderRequest.post(url(`/api/lists/${l.id}/invite`), { data: {} })).status()
	).toBe(403);
	for (const expiresIn of ['7', null, 0, -1, 30.01]) {
		expect(
			(await page.request.post(url(`/api/lists/${l.id}/invite`), { data: { expiresIn } })).status()
		).toBe(400);
	}
	const before = Date.now();
	const defaultInvite = await invitation(page.request, l.id);
	const hash = createHash('sha256').update(defaultInvite.token).digest('hex');
	const { data: stored, error } = await users.admin
		.from('invitations')
		.select('*')
		.eq('token_hash', hash)
		.single();
	expect(error).toBeNull();
	expect(new Date(stored!.expires_at).getTime()).toBeGreaterThanOrEqual(before + 7 * 86400000);
	expect(new Date(stored!.expires_at).getTime()).toBeLessThanOrEqual(Date.now() + 7 * 86400000);
	expect(defaultInvite.link).toBe(url(`/invite/${defaultInvite.token}`));
	await invitation(page.request, l.id, { expiresIn: 0.01 });
	await invitation(page.request, l.id, { expiresIn: 30 });
	expect((await recipientRequest.post(url(`/api/invite/${defaultInvite.token}`))).status()).toBe(
		200
	);
	expect((await recipientRequest.post(url(`/api/invite/${defaultInvite.token}`))).status()).toBe(
		200
	);
	const { data: memberships } = await users.admin
		.from('list_members')
		.select('*')
		.eq('list_id', l.id)
		.eq('user_id', recipient.id);
	expect(memberships).toHaveLength(1);
	for (const invalidation of ['expired', 'revoked'] as const) {
		const invite = await invitation(page.request, l.id);
		const tokenHash = createHash('sha256').update(invite.token).digest('hex');
		const change =
			invalidation === 'expired'
				? { expires_at: new Date(Date.now() - 60000).toISOString() }
				: { revoked_at: new Date().toISOString() };
		const { error: updateError } = await users.admin
			.from('invitations')
			.update(change)
			.eq('token_hash', tokenHash);
		expect(updateError).toBeNull();
		expect((await outsiderRequest.post(url(`/api/invite/${invite.token}`))).status()).toBe(400);
	}
	expect((await outsiderRequest.post(url(`/api/invite/${randomUUID()}`))).status()).toBe(400);
	const { data: outsiderMembership, error: membershipError } = await users.admin
		.from('list_members')
		.select('user_id')
		.eq('list_id', l.id)
		.eq('user_id', outsider.id);
	expect(membershipError).toBeNull();
	expect(outsiderMembership).toHaveLength(0);
});

test('only an owner may remove members; members may leave and outsiders cannot', async ({
	browser,
	page,
	users
}) => {
	const owner = await users.create('api-members-owner');
	const first = await users.create('api-members-first');
	const second = await users.create('api-members-second');
	const outsider = await users.create('api-members-outsider');
	const l = await list(users.admin, owner.id);
	await member(users.admin, l.id, first.id);
	await member(users.admin, l.id, second.id);
	await users.signIn(page, owner);
	const firstRequest = await actor(browser, (p) => users.signIn(p, first));
	const outsiderRequest = await actor(browser, (p) => users.signIn(p, outsider));
	expect((await firstRequest.delete(url(`/api/lists/${l.id}/members/${second.id}`))).status()).toBe(
		403
	);
	expect(
		(await outsiderRequest.delete(url(`/api/lists/${l.id}/members/${second.id}`))).status()
	).toBe(403);
	expect((await outsiderRequest.post(url(`/api/lists/${l.id}/members/leave`))).status()).toBe(403);
	const { data: before } = await users.admin
		.from('list_members')
		.select('user_id')
		.eq('list_id', l.id);
	expect(before?.map((row) => row.user_id).sort()).toEqual([first.id, second.id].sort());
	expect((await page.request.delete(url(`/api/lists/${l.id}/members/${second.id}`))).status()).toBe(
		200
	);
	expect((await firstRequest.post(url(`/api/lists/${l.id}/members/leave`))).status()).toBe(200);
	expect(
		(
			await firstRequest.post(url(`/api/lists/${l.id}/tasks`), { data: { title: 'denied' } })
		).status()
	).toBe(403);
	const { data: after, error } = await users.admin
		.from('list_members')
		.select('*')
		.eq('list_id', l.id);
	expect(error).toBeNull();
	expect(after).toHaveLength(0);
});
