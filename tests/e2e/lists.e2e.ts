import { createHash, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { test, expect, type TestUser } from './fixtures';

async function list(admin: SupabaseClient, owner: TestUser, name = 'Shared errands') {
	const { data, error } = await admin
		.from('lists')
		.insert({ owner_id: owner.id, name })
		.select()
		.single();
	if (error) throw error;
	return data;
}

async function member(admin: SupabaseClient, listId: string, user: TestUser) {
	const { error } = await admin.from('list_members').insert({ list_id: listId, user_id: user.id });
	if (error) throw error;
}

test('dashboard shows only owned and shared lists, with navigation and sign-out', async ({
	page,
	browser,
	users
}) => {
	const owner = await users.create('owner');
	const shared = await users.create('member');
	const outsider = await users.create('outsider');
	const owned = await list(users.admin, owner, 'Owner list');
	await member(users.admin, owned.id, shared);
	await list(users.admin, outsider, 'Private list');

	await page.goto('/lists');
	await expect(page).toHaveURL(/\/auth/);
	await users.signIn(page, owner);
	await expect(page.getByRole('link', { name: 'Owner list' })).toBeVisible();
	await expect(page.getByText('Your list', { exact: true })).toBeVisible();
	await expect(page.getByText('Private list')).toHaveCount(0);
	await page.getByRole('link', { name: 'Account settings' }).click();
	await expect(page).toHaveURL(/\/account/);
	await page.getByRole('link', { name: /back to lists/i }).click();
	await page.getByRole('link', { name: 'Owner list' }).click();
	await expect(page).toHaveURL(new RegExp(`/lists/${owned.id}`));
	await page.getByRole('link', { name: /^All Lists/ }).click();

	const context = await browser.newContext();
	const memberPage = await context.newPage();
	await users.signIn(memberPage, shared);
	await expect(memberPage.getByRole('link', { name: 'Owner list' })).toBeVisible();
	await expect(memberPage.getByText('Shared list')).toBeVisible();
	await expect(memberPage.getByRole('button', { name: 'Delete' })).toHaveCount(0);
	await context.close();
	await page.getByRole('button', { name: 'Sign out' }).click();
	await page.goto(`/lists/${owned.id}`);
	await expect(page).toHaveURL(/\/auth/);
});

test('empty dashboard creates trimmed names once and persists after reload', async ({
	page,
	users
}) => {
	const owner = await users.create('creator');
	await users.signIn(page, owner);
	await expect(page.getByText('No lists yet. Create one to get started!')).toBeVisible();
	const name = page.getByPlaceholder('List name');
	const create = page.getByRole('button', { name: 'Create', exact: true });
	await expect(create).toBeDisabled();
	await name.fill('   ');
	await expect(create).toBeDisabled();
	await name.fill('  Shopping  ');
	await create.dblclick();
	await expect(page.getByRole('link', { name: 'Shopping', exact: true })).toHaveCount(1);
	await page.reload();
	await expect(page.getByRole('link', { name: 'Shopping', exact: true })).toBeVisible();
	const { data, error } = await users.admin
		.from('lists')
		.select('name, owner_id')
		.eq('owner_id', owner.id);
	expect(error).toBeNull();
	expect(data).toEqual([{ name: 'Shopping', owner_id: owner.id }]);
});

test('list form enforces length and reports creation failures', async ({ page, users }) => {
	await users.signIn(page, await users.create('validation'));
	const input = page.getByPlaceholder('List name');
	await input.fill('a'.repeat(121));
	await expect(input).toHaveValue('a'.repeat(120));
	await page.route('**/api/lists', (route) =>
		route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
	);
	await page.getByRole('button', { name: 'Create', exact: true }).click();
	await expect(page.getByRole('alert')).toContainText('Unable to create list');
	await expect(input).toHaveValue('a'.repeat(120));
});

test('list creation disables repeated submissions while a request is pending', async ({
	page,
	users
}) => {
	const owner = await users.create('loading');
	await users.signIn(page, owner);
	let releaseRequest: () => void = () => {};
	const pending = new Promise<void>((resolve) => {
		releaseRequest = resolve;
	});
	let requests = 0;
	await page.route('**/api/lists', async (route) => {
		requests++;
		await pending;
		await route.continue();
	});
	await page.getByPlaceholder('List name').fill('Pending list');
	await page.getByRole('button', { name: 'Create', exact: true }).click();
	try {
		await expect(page.getByRole('button', { name: 'Creating...' })).toBeDisabled();
		await expect(page.getByPlaceholder('List name')).toBeDisabled();
		expect(requests).toBe(1);
	} finally {
		releaseRequest();
	}
	await expect(page.getByRole('link', { name: 'Pending list' })).toBeVisible();
	const { data, error } = await users.admin.from('lists').select('id').eq('owner_id', owner.id);
	if (error) throw error;
	expect(data).toHaveLength(1);
});

test('cancel and confirm list deletion', async ({ page, users }) => {
	const owner = await users.create('delete');
	const target = await list(users.admin, owner, 'To delete');
	await users.signIn(page, owner);
	page.once('dialog', (dialog) => dialog.dismiss());
	await page.getByRole('button', { name: 'Delete' }).click();
	await expect(page.getByRole('link', { name: 'To delete' })).toBeVisible();
	page.once('dialog', (dialog) => dialog.accept());
	await page.getByRole('button', { name: 'Delete' }).click();
	await expect(page.getByRole('link', { name: 'To delete' })).toHaveCount(0);
	await page.reload();
	await expect(page.getByRole('link', { name: 'To delete' })).toHaveCount(0);
	const { data, error } = await users.admin.from('lists').select('id').eq('id', target.id);
	expect(error).toBeNull();
	expect(data).toEqual([]);
});

test('detail pages reject inaccessible, malformed and nonexistent IDs', async ({ page, users }) => {
	const owner = await users.create('owner');
	const outsider = await users.create('outsider');
	const target = await list(users.admin, owner, 'Secret list name');
	await page.goto(`/lists/${target.id}`);
	await expect(page).toHaveURL(/\/auth/);
	await users.signIn(page, outsider);
	for (const id of [target.id, randomUUID(), 'not-a-uuid']) {
		const response = await page.goto(`/lists/${id}`);
		expect(response?.status()).toBe(404);
		await expect(page.getByText('Secret list name')).toHaveCount(0);
	}
});

test('task names open the edit page and validate task association', async ({ page, users }) => {
	const owner = await users.create('task-editor');
	const target = await list(users.admin, owner);
	const other = await list(users.admin, owner, 'Other list');
	const { data: tasks, error } = await users.admin
		.from('tasks')
		.insert([
			{ list_id: target.id, title: 'Active task', is_complete: false },
			{ list_id: target.id, title: 'Completed task', is_complete: true },
			{ list_id: other.id, title: 'Other task', is_complete: false }
		])
		.select('id, title');
	if (error) throw error;
	const active = tasks.find((task) => task.title === 'Active task')!;
	const completed = tasks.find((task) => task.title === 'Completed task')!;
	const otherTask = tasks.find((task) => task.title === 'Other task')!;

	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	await page.getByRole('link', { name: 'Active task' }).click();
	await expect(page).toHaveURL(new RegExp(`/lists/${target.id}/tasks/${active.id}/edit$`));
	const name = page.getByRole('textbox', { name: 'Task Title' });
	await expect(name).toHaveValue('Active task');
	await page.reload();
	await expect(name).toHaveValue('Active task');
	await page.getByRole('link', { name: 'Back to list' }).click();
	await expect(page.getByRole('link', { name: 'Active task' })).toBeVisible();
	await page.getByText('Completed (1)').click();
	await page.getByRole('link', { name: 'Completed task' }).click();
	await expect(page).toHaveURL(new RegExp(`/tasks/${completed.id}/edit$`));
	await expect(name).toHaveValue('Completed task');

	for (const id of [otherTask.id, randomUUID(), 'not-a-uuid']) {
		const response = await page.goto(`/lists/${target.id}/tasks/${id}/edit`);
		expect(response?.status()).toBe(404);
	}
});

test('task title edits can be saved or discarded with a warning', async ({ page, users }) => {
	const owner = await users.create('task-title-edit');
	const target = await list(users.admin, owner);
	const { error } = await users.admin
		.from('tasks')
		.insert({ list_id: target.id, title: 'Original task' });
	if (error) throw error;

	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	await page.waitForLoadState('networkidle');
	await page.getByRole('link', { name: 'Original task' }).click();
	await expect(page).toHaveURL(/\/edit$/);
	const name = page.getByRole('textbox', { name: 'Task Title' });
	const save = page.getByRole('button', { name: 'Save', exact: true });
	await expect(save).toBeDisabled();
	await name.fill('   ');
	await expect(save).toBeDisabled();
	await name.fill('Changed task');
	await page.getByRole('link', { name: 'Back to list' }).click();
	const confirmDiscard = page.getByRole('dialog', { name: 'Discard changes?' });
	await expect(confirmDiscard).toBeVisible();
	await confirmDiscard.getByRole('button', { name: 'Cancel' }).click();
	await expect(name).toHaveValue('Changed task');
	await expect(page.getByRole('link', { name: 'Back to list' })).toBeFocused();
	await page.getByRole('link', { name: 'Back to list' }).click();
	await expect(confirmDiscard).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(confirmDiscard).not.toBeVisible();
	await expect(name).toHaveValue('Changed task');
	await page.getByRole('link', { name: 'Back to list' }).click();
	await confirmDiscard.getByRole('button', { name: 'Discard changes' }).click();
	await expect(page.getByRole('link', { name: 'Original task' })).toBeVisible();

	await page.getByRole('link', { name: 'Original task' }).click();
	await expect(page).toHaveURL(/\/edit$/);
	await name.fill('  Saved task  ');
	await save.click();
	await expect(page.getByRole('link', { name: 'Saved task' })).toBeVisible();
	await page.reload();
	await expect(page.getByRole('link', { name: 'Saved task' })).toBeVisible();
});

test('closing the page with unsaved changes uses the browser warning', async ({ page, users }) => {
	const owner = await users.create('task-title-close');
	const target = await list(users.admin, owner);
	const { error } = await users.admin
		.from('tasks')
		.insert({ list_id: target.id, title: 'Original task' });
	if (error) throw error;
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	await page.waitForLoadState('networkidle');
	await page.getByRole('link', { name: 'Original task' }).click();
	await expect(page).toHaveURL(/\/edit$/);
	const name = page.getByRole('textbox', { name: 'Task Title' });
	await name.fill('Unsaved task');
	const warning = page.waitForEvent('dialog');
	await page.close({ runBeforeUnload: true });
	const dialog = await warning;
	expect(dialog.type()).toBe('beforeunload');
	await dialog.dismiss();
	await expect(name).toHaveValue('Unsaved task');
});

test('failed task title saves keep the draft available', async ({ page, users }) => {
	const owner = await users.create('task-title-error');
	const target = await list(users.admin, owner);
	const { error } = await users.admin
		.from('tasks')
		.insert({ list_id: target.id, title: 'Original task' });
	if (error) throw error;
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	await page.waitForLoadState('networkidle');
	await page.getByRole('link', { name: 'Original task' }).click();
	await expect(page).toHaveURL(/\/edit$/);
	await page.route('**/api/lists/**/tasks/**', (route) =>
		route.fulfill({
			status: 500,
			contentType: 'application/json',
			body: JSON.stringify({ message: 'Could not update task' })
		})
	);
	const name = page.getByRole('textbox', { name: 'Task Title' });
	await name.fill('Unsaved draft');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByRole('alert')).toContainText('Could not update task');
	await expect(name).toHaveValue('Unsaved draft');
});

test('discarding changes with browser back preserves forward history', async ({ page, users }) => {
	const owner = await users.create('task-title-history');
	const target = await list(users.admin, owner);
	const { error } = await users.admin
		.from('tasks')
		.insert({ list_id: target.id, title: 'Original task' });
	if (error) throw error;
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	await page.waitForLoadState('networkidle');
	await page.getByRole('link', { name: 'Original task' }).click();
	await expect(page).toHaveURL(/\/edit$/);
	await page.getByRole('textbox', { name: 'Task Title' }).fill('Unsaved task');

	await page.evaluate(() => history.back());
	const dialog = page.getByRole('dialog', { name: 'Discard changes?' });
	await expect(dialog).toBeVisible();
	await dialog.getByRole('button', { name: 'Discard changes' }).click();
	await expect(page.getByRole('link', { name: 'Original task' })).toBeVisible();
	await page.goForward();
	await expect(page.getByRole('textbox', { name: 'Task Title' })).toHaveValue('Original task');
});

test('a pending task save blocks repeat submissions and in-app navigation', async ({
	page,
	users
}) => {
	const owner = await users.create('task-title-pending');
	const target = await list(users.admin, owner);
	const { error } = await users.admin
		.from('tasks')
		.insert({ list_id: target.id, title: 'Original task' });
	if (error) throw error;
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	await page.waitForLoadState('networkidle');
	await page.getByRole('link', { name: 'Original task' }).click();
	await expect(page).toHaveURL(/\/edit$/);

	let releaseRequest: () => void = () => {};
	const pending = new Promise<void>((resolve) => {
		releaseRequest = resolve;
	});
	let requests = 0;
	await page.route('**/api/lists/**/tasks/**', async (route) => {
		requests++;
		await pending;
		await route.continue();
	});
	const name = page.getByRole('textbox', { name: 'Task Title' });
	await name.fill('Saved task');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	try {
		await expect(page.getByRole('button', { name: 'Saving...' })).toBeDisabled();
		await expect(name).toBeDisabled();
		await page.getByRole('link', { name: 'Back to list' }).click();
		await expect(page.getByRole('alert')).toContainText('Please wait');
		expect(requests).toBe(1);
	} finally {
		releaseRequest();
	}
	await expect(page.getByRole('link', { name: 'Saved task' })).toBeVisible();
});

test('owner and member add, complete, remove and restore tasks across sessions', async ({
	page,
	browser,
	users
}) => {
	const owner = await users.create('owner');
	const shared = await users.create('member');
	const target = await list(users.admin, owner);
	await member(users.admin, target.id, shared);
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	await expect(page.getByRole('heading', { name: 'Shared errands' })).toBeVisible();
	await expect(page.getByText('No tasks yet. Add one to get started!')).toBeVisible();
	const input = page.getByRole('textbox', { name: 'New task title' });
	await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeDisabled();
	await input.fill('  ');
	await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeDisabled();
	await input.fill('  Buy milk  ');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByText('Buy milk', { exact: true })).toBeVisible();
	await page.reload();
	await expect(page.getByText('Buy milk', { exact: true })).toBeVisible();

	const context = await browser.newContext();
	const memberPage = await context.newPage();
	await users.signIn(memberPage, shared);
	await memberPage.goto(`/lists/${target.id}`);
	await memberPage.getByRole('button', { name: 'Mark complete: Buy milk' }).click();
	await expect(memberPage.getByText('No active tasks.')).toBeVisible();
	await memberPage.getByText('Completed (1)').click();
	await expect(memberPage.getByRole('button', { name: 'Mark incomplete: Buy milk' })).toBeVisible();
	await memberPage.getByRole('button', { name: 'Move Buy milk to Removed' }).click();
	await memberPage.getByText('Removed (1)').click();
	await expect(memberPage.getByRole('status')).toContainText('Buy milk moved to Removed.');
	await memberPage.getByRole('button', { name: 'Restore Buy milk' }).click();
	await expect(memberPage.getByRole('status')).toContainText('Buy milk restored.');
	await memberPage.reload();
	await memberPage.getByText('Completed (1)').click();
	await memberPage.getByRole('button', { name: 'Mark incomplete: Buy milk' }).click();
	await expect(memberPage.getByRole('button', { name: 'Mark complete: Buy milk' })).toBeVisible();
	await page.reload();
	await expect(page.getByRole('button', { name: 'Mark complete: Buy milk' })).toBeVisible();
	await context.close();
});

test('confirming bulk removal moves completed tasks from a collapsed section', async ({
	page,
	users
}) => {
	const owner = await users.create('bulk-remove');
	const target = await list(users.admin, owner);
	const { error } = await users.admin.from('tasks').insert([
		{ list_id: target.id, title: 'Completed one', is_complete: true },
		{ list_id: target.id, title: 'Completed two', is_complete: true },
		{ list_id: target.id, title: 'Still active', is_complete: false }
	]);
	if (error) throw error;
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);

	const completed = page.locator('details').filter({ has: page.getByText('Completed (2)') });
	const remove = page.getByRole('button', { name: 'Remove completed', exact: true });
	await expect(completed).not.toHaveAttribute('open');
	await remove.click();
	const dialog = page.getByRole('dialog', { name: 'Remove completed tasks?' });
	await expect(dialog).toBeVisible();
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog).not.toBeVisible();
	await expect(remove).toBeFocused();

	await remove.click();
	await page.keyboard.press('Escape');
	await expect(dialog).not.toBeVisible();
	await expect(remove).toBeFocused();
	await expect(completed).not.toHaveAttribute('open');
	const before = await users.admin
		.from('tasks')
		.select('deleted')
		.eq('list_id', target.id)
		.eq('is_complete', true);
	if (before.error) throw before.error;
	expect(before.data).toEqual([{ deleted: false }, { deleted: false }]);

	await remove.click();
	await dialog.getByRole('button', { name: 'Remove completed', exact: true }).click();
	await expect(page.getByText('Completed (0)')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Mark complete: Still active' })).toBeVisible();
	await expect(page.getByText('Removed (2)')).toBeVisible();
	await page.reload();
	await expect(page.getByText('Completed (0)')).toBeVisible();
	await page.getByText('Removed (2)').click();
	await page.getByRole('button', { name: 'Restore Completed one' }).click();
	await expect(page.getByText('Completed (1)')).toBeVisible();
	await expect(page.getByText('Removed (1)')).toBeVisible();
});

test('bulk removal reports partial failures and allows retry', async ({ page, users }) => {
	const owner = await users.create('bulk-retry');
	const target = await list(users.admin, owner);
	const { data, error } = await users.admin
		.from('tasks')
		.insert([
			{ list_id: target.id, title: 'Removal succeeds', is_complete: true },
			{ list_id: target.id, title: 'Removal fails', is_complete: true }
		])
		.select('id, title');
	if (error) throw error;
	const failedTask = data.find((task) => task.title === 'Removal fails');
	if (!failedTask) throw new Error('Failed task was not created');
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	const endpoint = `**/api/lists/${target.id}/tasks/${failedTask.id}`;
	await page.route(endpoint, (route) =>
		route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
	);
	await page.getByRole('button', { name: 'Remove completed', exact: true }).click();
	await page
		.getByRole('dialog', { name: 'Remove completed tasks?' })
		.getByRole('button', { name: 'Remove completed', exact: true })
		.click();
	await expect(page.getByRole('alert')).toContainText('Could not move 1 completed task');
	await expect(page.getByText('Completed (1)')).toBeVisible();
	await expect(page.getByText('Removed (1)')).toBeVisible();

	await page.unroute(endpoint);
	await page.getByRole('button', { name: 'Remove completed', exact: true }).click();
	await page
		.getByRole('dialog', { name: 'Remove completed tasks?' })
		.getByRole('button', { name: 'Remove completed', exact: true })
		.click();
	await expect(page.getByText('Completed (0)')).toBeVisible();
	await expect(page.getByText('Removed (2)')).toBeVisible();
	await expect(page.getByRole('alert')).toHaveCount(0);
});

test('owner restores an active task and a member can add another task', async ({
	page,
	browser,
	users
}) => {
	const owner = await users.create('active-owner');
	const shared = await users.create('active-member');
	const target = await list(users.admin, owner);
	await member(users.admin, target.id, shared);
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	await page.getByRole('textbox', { name: 'New task title' }).fill('Active task');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await page.getByRole('button', { name: 'Move Active task to Removed' }).click();
	await page.getByText('Removed (1)').click();
	await page.getByRole('button', { name: 'Restore Active task' }).click();
	await expect(page.getByRole('heading', { name: 'Tasks (1)' })).toBeVisible();
	await page.reload();
	await expect(page.getByRole('button', { name: 'Mark complete: Active task' })).toBeVisible();
	const context = await browser.newContext();
	const memberPage = await context.newPage();
	await users.signIn(memberPage, shared);
	await memberPage.goto(`/lists/${target.id}`);
	await memberPage.getByRole('textbox', { name: 'New task title' }).fill('Member task');
	await memberPage.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(memberPage.getByText('Member task', { exact: true })).toBeVisible();
	await page.reload();
	await expect(page.getByText('Member task', { exact: true })).toBeVisible();
	await context.close();
});

for (const role of ['owner', 'member'] as const) {
	test(`${role} can add, complete, remove and restore tasks`, async ({ page, users }) => {
		const owner = await users.create('task-matrix-owner');
		const collaborator = await users.create('task-matrix-member');
		const target = await list(users.admin, owner);
		await member(users.admin, target.id, collaborator);
		await users.signIn(page, role === 'owner' ? owner : collaborator);
		await page.goto(`/lists/${target.id}`);
		await page.getByRole('textbox', { name: 'New task title' }).fill('Matrix task');
		await page.getByRole('button', { name: 'Add', exact: true }).click();
		await page.getByRole('button', { name: 'Mark complete: Matrix task' }).click();
		await expect(page.getByRole('heading', { name: 'Tasks (0)' })).toBeVisible();
		await page.getByText('Completed (1)').click();
		await expect(page.getByText('Matrix task', { exact: true })).toHaveClass(/line-through/);
		await page.getByRole('button', { name: 'Move Matrix task to Removed' }).click();
		await page.getByText('Removed (1)').click();
		await page.getByRole('button', { name: 'Restore Matrix task' }).click();
		await expect(page.getByRole('button', { name: 'Mark incomplete: Matrix task' })).toBeVisible();
		await page.getByRole('button', { name: 'Mark incomplete: Matrix task' }).click();
		await expect(page.getByRole('button', { name: 'Mark complete: Matrix task' })).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Tasks (1)' })).toBeVisible();
		await page.reload();
		await expect(page.getByRole('button', { name: 'Mark complete: Matrix task' })).toBeVisible();
	});
}

test('task sections open and close and input is limited to 500 characters', async ({
	page,
	users
}) => {
	const owner = await users.create('task-limits');
	const target = await list(users.admin, owner);
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	for (const [section, empty] of [
		['Completed (0)', 'No completed tasks.'],
		['Removed (0)', 'No removed tasks.']
	]) {
		await page.getByText(section).click();
		await expect(page.getByText(empty)).toBeVisible();
		await page.getByText(section).click();
		await expect(page.getByText(empty)).not.toBeVisible();
	}
	const input = page.getByRole('textbox', { name: 'New task title' });
	await input.fill('x'.repeat(501));
	await expect(input).toHaveValue('x'.repeat(500));
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	// Reloading before the save finishes would cancel the request.
	await expect(page.getByText('x'.repeat(500), { exact: true })).toBeVisible();
	await page.reload();
	await expect(page.getByText('x'.repeat(500), { exact: true })).toBeVisible();
});

test('task request errors are announced and a retry succeeds', async ({ page, users }) => {
	const owner = await users.create('retry');
	const target = await list(users.admin, owner);
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	const endpoint = `**/api/lists/${target.id}/tasks`;
	await page.route(endpoint, (route) =>
		route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"Try again"}' })
	);
	await page.getByRole('textbox', { name: 'New task title' }).fill('Retry task');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByRole('alert')).toContainText('Could not add task');
	await page.unroute(endpoint);
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByText('Retry task', { exact: true })).toBeVisible();
});

test('a refresh failure after a successful task removal reports that the change was saved', async ({
	page,
	users
}) => {
	test.fail(true, 'A failed SvelteKit invalidation currently replaces the page with a 500 error.');
	const owner = await users.create('refresh-failure');
	const target = await list(users.admin, owner);
	const { error } = await users.admin
		.from('tasks')
		.insert({ list_id: target.id, title: 'Saved removal' });
	if (error) throw error;
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	let refreshInterrupted = false;
	await page.route('**/*__data.json*', (route) => {
		refreshInterrupted = true;
		return route.abort();
	});
	await page.getByRole('button', { name: 'Move Saved removal to Removed' }).click();
	await expect.poll(() => refreshInterrupted).toBe(true);
	await expect.soft(page.getByRole('alert')).toContainText('The change was saved');
	const { data, error: taskError } = await users.admin
		.from('tasks')
		.select('deleted')
		.eq('list_id', target.id)
		.single();
	if (taskError) throw taskError;
	expect(data.deleted).toBe(true);
});

test('members and invite panels are exclusive and enforce owner controls', async ({
	page,
	browser,
	users
}) => {
	const owner = await users.create('owner');
	const shared = await users.create('member');
	const target = await list(users.admin, owner);
	await member(users.admin, target.id, shared);
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	await page.getByRole('button', { name: 'Members', exact: true }).click();
	await expect(page.getByText('owner', { exact: true })).toHaveCount(2);
	await expect(page.getByText('member', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Remove', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Invite', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Members', exact: true })).not.toBeVisible();
	await expect(page.getByRole('heading', { name: 'Invite members' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Leave' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Invite', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Invite members' })).not.toBeVisible();
	await page.getByRole('button', { name: 'Members', exact: true }).click();
	await page.getByRole('button', { name: 'Members', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Members', exact: true })).not.toBeVisible();

	const context = await browser.newContext();
	const memberPage = await context.newPage();
	await users.signIn(memberPage, shared);
	await memberPage.goto(`/lists/${target.id}`);
	await expect(memberPage.getByRole('button', { name: 'Invite', exact: true })).toHaveCount(0);
	await memberPage.getByRole('button', { name: 'Members', exact: true }).click();
	await expect(memberPage.getByRole('button', { name: 'Remove', exact: true })).toHaveCount(0);
	memberPage.once('dialog', (dialog) => dialog.dismiss());
	await memberPage.getByRole('button', { name: 'Leave', exact: true }).click();
	await expect(memberPage).toHaveURL(new RegExp(`/lists/${target.id}`));
	memberPage.once('dialog', (dialog) => dialog.accept());
	await memberPage.getByRole('button', { name: 'Leave', exact: true }).click();
	await expect(memberPage).toHaveURL(/\/lists$/);
	await expect(memberPage.getByRole('link', { name: 'Shared errands' })).toHaveCount(0);
	await memberPage.goto(`/lists/${target.id}`);
	await expect(memberPage.getByRole('heading', { name: 'Shared errands' })).toHaveCount(0);
	await context.close();
});

test('members view shows collaborator pictures loaded with the page', async ({ page, users }) => {
	const owner = await users.create('owner');
	const shared = await users.create('member');
	const target = await list(users.admin, owner);
	await member(users.admin, target.id, shared);
	const path = `${shared.id}/${randomUUID()}.webp`;
	const picture = await sharp({
		create: { width: 250, height: 250, channels: 3, background: '#ff00aa' }
	})
		.webp()
		.toBuffer();
	const upload = await users.admin.storage
		.from('profile-pictures')
		.upload(path, picture, { contentType: 'image/webp' });
	expect(upload.error).toBeNull();
	const update = await users.admin
		.from('profiles')
		.update({ avatar_path: path })
		.eq('id', shared.id);
	expect(update.error).toBeNull();
	await users.signIn(page, owner);
	const pictureRequests: string[] = [];
	page.on('request', (request) => {
		if (request.url().includes('/storage/v1/')) pictureRequests.push(request.url());
	});
	await page.goto(`/lists/${target.id}`);
	await page.waitForLoadState('networkidle');
	expect(pictureRequests).toHaveLength(1);
	await page.getByRole('button', { name: 'Members', exact: true }).click();
	const images = page.getByRole('region', { name: 'Members' }).locator('img');
	await expect(images).toHaveCount(1);
	await expect(images).toHaveJSProperty('naturalWidth', 250);
	// No second request, so an expired signed URL cannot break the opened panel.
	expect(pictureRequests).toHaveLength(1);
});

test('owner removes a member and revokes access', async ({ page, browser, users }) => {
	const owner = await users.create('owner');
	const shared = await users.create('member');
	const target = await list(users.admin, owner);
	await member(users.admin, target.id, shared);
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	await page.getByRole('button', { name: 'Members', exact: true }).click();
	await page.getByRole('button', { name: 'Remove', exact: true }).click();
	await expect(page.getByText('member', { exact: true })).toHaveCount(0);
	const context = await browser.newContext();
	const memberPage = await context.newPage();
	await users.signIn(memberPage, shared);
	const response = await memberPage.goto(`/lists/${target.id}`);
	expect(response?.status()).toBe(404);
	await context.close();
});

for (const width of [375, 1280]) {
	test(`primary list controls remain usable at ${width}px`, async ({ page, users }) => {
		await page.setViewportSize({ width, height: 800 });
		const owner = await users.create('layout');
		const target = await list(users.admin, owner, 'L'.repeat(120));
		await users.signIn(page, owner);
		await page.goto(`/lists/${target.id}`);
		const input = page.getByRole('textbox', { name: 'New task title' });
		const add = page.getByRole('button', { name: 'Add', exact: true });
		await expect(input).toBeVisible();
		await expect(add).toBeInViewport();
		await input.fill('A long task '.repeat(30));
		await add.click();
		await expect(page.getByRole('button', { name: /Mark complete:/ })).toBeVisible();
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			width
		);
	});
}

test('list-name field has a programmatic label', async ({ page, users }) => {
	await users.signIn(page, await users.create('label'));
	await expect(page.getByLabel('List name')).toBeVisible();
});

test('panel buttons expose expanded state', async ({ page, users }) => {
	const owner = await users.create('accessibility');
	const target = await list(users.admin, owner);
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	const members = page.getByRole('button', { name: 'Members', exact: true });
	const invite = page.getByRole('button', { name: 'Invite', exact: true });
	await expect(members).toHaveAttribute('aria-expanded', 'false');
	await expect(invite).toHaveAttribute('aria-expanded', 'false');
	await members.click();
	await expect(members).toHaveAttribute('aria-expanded', 'true');
	await invite.click();
	await expect(members).toHaveAttribute('aria-expanded', 'false');
	await expect(invite).toHaveAttribute('aria-expanded', 'true');
	await invite.click();
	await expect(invite).toHaveAttribute('aria-expanded', 'false');
});

test('owner copies a seven-day invite and another user can join', async ({
	page,
	browser,
	context,
	users
}) => {
	const owner = await users.create('owner');
	const shared = await users.create('joiner');
	const target = await list(users.admin, owner);
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	await page.getByRole('button', { name: 'Invite', exact: true }).click();
	await page.getByRole('button', { name: 'Copy invite link' }).click();
	await expect(page.getByRole('button', { name: /Copied/ })).toBeVisible();
	const link = await page.evaluate(() => navigator.clipboard.readText());
	expect(new URL(link).pathname).toMatch(/^\/invite\/[^/]+$/);
	const token = new URL(link).pathname.split('/').pop();
	if (!token) throw new Error('Invitation link did not contain a token.');
	const { data, error } = await users.admin
		.from('invitations')
		.select('expires_at')
		.eq('token_hash', createHash('sha256').update(token).digest('hex'))
		.single();
	if (error || !data) throw error ?? new Error('Invitation not found.');
	expect(Date.parse(data.expires_at) - Date.now()).toBeGreaterThan(6.99 * 24 * 60 * 60 * 1000);
	expect(Date.parse(data.expires_at) - Date.now()).toBeLessThanOrEqual(7 * 24 * 60 * 60 * 1000);
	const guestContext = await browser.newContext();
	const guestPage = await guestContext.newPage();
	await users.signIn(guestPage, shared);
	await guestPage.goto(link);
	await guestPage.getByRole('button', { name: /accept/i }).click();
	await expect(guestPage).toHaveURL(new RegExp(`/lists/${target.id}`));
	await guestContext.close();
});

test('clipboard failure is announced instead of reporting success', async ({ page, users }) => {
	const owner = await users.create('clipboard');
	const target = await list(users.admin, owner);
	await page.addInitScript(() => {
		Object.defineProperty(navigator, 'clipboard', {
			value: { writeText: () => Promise.reject(new Error('Clipboard denied')) }
		});
	});
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	await page.getByRole('button', { name: 'Invite', exact: true }).click();
	await page.getByRole('button', { name: 'Copy invite link' }).click();
	await expect.soft(page.getByRole('alert')).toContainText(/clipboard|copy/i);
	await expect(page.getByRole('button', { name: /Copied/ })).toHaveCount(0);
});

test('invite creation failure is announced instead of reporting success', async ({
	page,
	users
}) => {
	const owner = await users.create('invite-error');
	const target = await list(users.admin, owner);
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	await page.route(`**/api/lists/${target.id}/invite`, (route) =>
		route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
	);
	await page.getByRole('button', { name: 'Invite', exact: true }).click();
	await page.getByRole('button', { name: 'Copy invite link' }).click();
	await expect.soft(page.getByRole('alert')).toContainText(/invite|copy/i);
	await expect(page.getByRole('button', { name: /Copied/ })).toHaveCount(0);
});

test('list deletion failure is visible and leaves the list intact', async ({ page, users }) => {
	const owner = await users.create('delete-error');
	const target = await list(users.admin, owner, 'Keep this list');
	await users.signIn(page, owner);
	await page.route(`**/api/lists/${target.id}`, (route) =>
		route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
	);
	page.once('dialog', (dialog) => dialog.accept());
	await page.getByRole('button', { name: 'Delete' }).click();
	await expect.soft(page.getByRole('alert')).toContainText(/delete/i);
	await expect(page.getByRole('link', { name: 'Keep this list' })).toBeVisible();
});

test('member removal failure is announced and preserves membership', async ({ page, users }) => {
	const owner = await users.create('remove-error-owner');
	const shared = await users.create('remove-error-member');
	const target = await list(users.admin, owner);
	await member(users.admin, target.id, shared);
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	await page.route(`**/api/lists/${target.id}/members/${shared.id}`, (route) =>
		route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
	);
	await page.getByRole('button', { name: 'Members', exact: true }).click();
	await page.getByRole('button', { name: 'Remove', exact: true }).click();
	await expect.soft(page.getByRole('alert')).toContainText(/remove/i);
	const { data, error } = await users.admin
		.from('list_members')
		.select('user_id')
		.eq('list_id', target.id)
		.eq('user_id', shared.id);
	if (error) throw error;
	expect(data).toHaveLength(1);
});

test('leave failure is announced and preserves membership', async ({ page, users }) => {
	const owner = await users.create('leave-error-owner');
	const shared = await users.create('leave-error-member');
	const target = await list(users.admin, owner);
	await member(users.admin, target.id, shared);
	await users.signIn(page, shared);
	await page.goto(`/lists/${target.id}`);
	await page.route(`**/api/lists/${target.id}/members/leave`, (route) =>
		route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
	);
	page.once('dialog', (dialog) => dialog.accept());
	await page.getByRole('button', { name: 'Leave', exact: true }).click();
	await expect.soft(page.getByRole('alert')).toContainText(/leave/i);
	const { data, error } = await users.admin
		.from('list_members')
		.select('user_id')
		.eq('list_id', target.id)
		.eq('user_id', shared.id);
	if (error) throw error;
	expect(data).toHaveLength(1);
});

test('browser history and expired cookies do not reveal protected lists', async ({
	page,
	context,
	users
}) => {
	const owner = await users.create('history');
	const target = await list(users.admin, owner, 'Protected history');
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	await page.getByRole('link', { name: /^All Lists/ }).click();
	await expect(page).toHaveURL(/\/lists$/);
	await page.goBack();
	await expect(page.getByRole('heading', { name: 'Protected history' })).toBeVisible();
	await page.goForward();
	await page.getByRole('button', { name: 'Sign out' }).click();
	await page.goBack();
	await page.reload();
	await expect(page).toHaveURL(/\/auth/);
	await expect(page.getByText('Protected history')).toHaveCount(0);
	await users.signIn(page, owner);
	await context.clearCookies();
	await page.goto(`/lists/${target.id}`);
	await expect(page).toHaveURL(/\/auth/);
	await expect(page.getByText('Protected history')).toHaveCount(0);
});

test('keyboard can create a task and operate task sections', async ({ page, users }) => {
	const owner = await users.create('keyboard');
	const target = await list(users.admin, owner);
	await users.signIn(page, owner);
	await page.goto(`/lists/${target.id}`);
	const task = page.getByRole('textbox', { name: 'New task title' });
	await task.focus();
	await expect(task).toBeFocused();
	await page.keyboard.type('Keyboard task');
	await page.keyboard.press('Enter');
	const complete = page.getByRole('button', { name: 'Mark complete: Keyboard task' });
	await expect(complete).toBeVisible();
	await complete.focus();
	await page.keyboard.press('Space');
	const summary = page.getByText('Completed (1)');
	await summary.focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('button', { name: 'Mark incomplete: Keyboard task' })).toBeVisible();
});
