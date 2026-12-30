import { test, expect } from './fixtures';

test.use({ timezoneId: 'UTC' });

test('edits task details, previews Markdown, saves and clears the due date', async ({
	page,
	users
}) => {
	const owner = await users.create('Details owner');
	const list = await users.admin
		.from('lists')
		.insert({ owner_id: owner.id, name: 'Details list' })
		.select('id')
		.single();
	if (list.error) throw list.error;
	const task = await users.admin
		.from('tasks')
		.insert({ list_id: list.data.id, title: 'Lunch', created_by: owner.id })
		.select('id')
		.single();
	if (task.error) throw task.error;

	await users.signIn(page, owner);
	await page.goto(`/lists/${list.data.id}`);
	await page.getByRole('link', { name: 'Lunch' }).click();
	await page.getByRole('textbox', { name: 'Task Title' }).fill('Lunch plans');
	await page.getByText('High', { exact: true }).click();
	await page.getByLabel('Due date').fill('2099-01-04');
	await page.getByLabel('Time (optional)').fill('12:30');
	await page.getByRole('textbox', { name: 'Description', exact: true }).fill('**Noodle bar**');
	await page.getByRole('button', { name: 'Preview' }).click();
	await expect(page.getByText('Noodle bar', { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByRole('link', { name: 'Lunch plans' })).toBeVisible();
	await expect(page.getByText('High', { exact: true })).toBeVisible();
	await expect(page.getByLabel('Has description')).toBeVisible();
	await page.reload();
	await page.getByRole('link', { name: 'Lunch plans' }).click();
	await expect(page.getByRole('radio', { name: 'High' })).toBeChecked();
	await expect(page.getByLabel('Due date')).toHaveValue('2099-01-04');
	await expect(page.getByLabel('Time (optional)')).toHaveValue('12:30');
	await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue(
		'**Noodle bar**'
	);
	await expect(page.getByText(/Created by.*Details owner/)).toBeVisible();
	await expect(page.getByText(/Last edited by.*Details owner/)).toBeVisible();
	await page.getByRole('button', { name: 'Clear', exact: true }).click();
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByRole('link', { name: 'Lunch plans' })).toBeVisible();
	const saved = await users.admin.from('tasks').select('*').eq('id', task.data.id).single();
	expect(saved.error).toBeNull();
	expect(saved.data).toMatchObject({
		title: 'Lunch plans',
		priority: 'high',
		body: '**Noodle bar**',
		due_on: null,
		due_at: null,
		created_by: owner.id,
		edited_by: owner.id
	});
});

test('shows timed dates in each viewer timezone without changing the saved instant', async ({
	browser,
	users
}) => {
	const owner = await users.create('Timezone editor');
	const list = await users.admin
		.from('lists')
		.insert({ owner_id: owner.id, name: 'Timed tasks' })
		.select('id')
		.single();
	if (list.error) throw list.error;
	const task = await users.admin
		.from('tasks')
		.insert({
			list_id: list.data.id,
			title: 'Timed task',
			due_at: '2027-01-04T18:30:45Z'
		})
		.select('id')
		.single();
	if (task.error) throw task.error;

	for (const { timezoneId, date, time, title } of [
		{ timezoneId: 'America/New_York', date: '2027-01-04', time: '13:30', title: 'Timed task' },
		{ timezoneId: 'Asia/Tokyo', date: '2027-01-05', time: '03:30', title: 'Renamed task' }
	]) {
		const context = await browser.newContext({ baseURL: 'http://127.0.0.1:4173', timezoneId });
		try {
			const page = await context.newPage();
			await users.signIn(page, owner);
			await page.goto(`/lists/${list.data.id}`);
			await page.getByRole('link', { name: title }).click();
			await expect(page.getByLabel('Due date')).toHaveValue(date);
			await expect(page.getByLabel('Time (optional)')).toHaveValue(time);
			if (timezoneId === 'America/New_York') {
				await page.getByRole('textbox', { name: 'Task Title' }).fill('Renamed task');
				await page.getByRole('button', { name: 'Save', exact: true }).click();
				await expect(page.getByRole('link', { name: 'Renamed task' })).toBeVisible();
			} else {
				await page.getByRole('link', { name: 'Back to list' }).click();
			}
		} finally {
			await context.close();
		}
	}
	const saved = await users.admin.from('tasks').select('due_at').eq('id', task.data.id).single();
	expect(saved.error).toBeNull();
	expect(new Date(saved.data.due_at).toISOString()).toBe('2027-01-04T18:30:45.000Z');
});

test('shows a lock dialog to another member and allows editing after release', async ({
	page,
	browser,
	users
}) => {
	const owner = await users.create('Lock owner');
	const member = await users.create('Lock member');
	const list = await users.admin
		.from('lists')
		.insert({ owner_id: owner.id, name: 'Shared locks' })
		.select('id')
		.single();
	if (list.error) throw list.error;
	const membership = await users.admin
		.from('list_members')
		.insert({ list_id: list.data.id, user_id: member.id });
	if (membership.error) throw membership.error;
	const task = await users.admin
		.from('tasks')
		.insert({ list_id: list.data.id, title: 'Locked task' })
		.select('id')
		.single();
	if (task.error) throw task.error;

	await users.signIn(page, owner);
	await page.goto(`/lists/${list.data.id}`);
	await page.getByRole('link', { name: 'Locked task' }).click();
	await expect(page.getByRole('heading', { name: 'Edit Task' })).toBeVisible();

	const context = await browser.newContext({ baseURL: 'http://127.0.0.1:4173', timezoneId: 'UTC' });
	try {
		const memberPage = await context.newPage();
		await users.signIn(memberPage, member);
		await memberPage.goto(`/lists/${list.data.id}`);
		await memberPage.getByRole('link', { name: 'Locked task' }).click();
		const dialog = memberPage.getByRole('dialog', { name: 'Task is being edited' });
		await expect(dialog).toContainText('Lock owner');
		await dialog.getByRole('button', { name: 'OK' }).click();
		await memberPage.goto(`/lists/${list.data.id}/tasks/${task.data.id}/edit`);
		await expect(dialog).toContainText('Lock owner');
		await expect(memberPage).toHaveURL(new RegExp(`/lists/${list.data.id}$`));
		await dialog.getByRole('button', { name: 'OK' }).click();
		await page.getByRole('link', { name: 'Back to list' }).click();
		await expect(page.getByRole('link', { name: 'Locked task' })).toBeVisible();
		await memberPage.getByRole('link', { name: 'Locked task' }).click();
		await expect(memberPage.getByRole('heading', { name: 'Edit Task' })).toBeVisible();
	} finally {
		await context.close();
	}
});

test('preserves the draft when the edit lock is taken over', async ({ page, users }) => {
	const owner = await users.create('Draft owner');
	const list = await users.admin
		.from('lists')
		.insert({ owner_id: owner.id, name: 'Draft list' })
		.select('id')
		.single();
	if (list.error) throw list.error;
	const task = await users.admin
		.from('tasks')
		.insert({ list_id: list.data.id, title: 'Original task' })
		.select('id')
		.single();
	if (task.error) throw task.error;

	await users.signIn(page, owner);
	await page.goto(`/lists/${list.data.id}`);
	await page.getByRole('link', { name: 'Original task' }).click();
	const title = page.getByRole('textbox', { name: 'Task Title' });
	await title.fill('Unsaved draft');
	await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Draft notes');
	await page.getByRole('link', { name: 'Back to list' }).click();
	const discard = page.getByRole('dialog', { name: 'Discard changes?' });
	await expect(discard).toBeVisible();
	await discard.getByRole('button', { name: 'Cancel' }).click();
	const save = page.getByRole('button', { name: 'Save', exact: true });
	await expect(save).toBeEnabled();
	const takeover = await page.request.post(
		`/api/lists/${list.data.id}/tasks/${task.data.id}/lock`,
		{
			headers: { origin: 'http://127.0.0.1:4173' }
		}
	);
	expect(takeover.status()).toBe(200);
	await save.click();
	await expect(page.getByRole('alert')).toContainText(/lock.*lost/i);
	await expect(title).toHaveValue('Unsaved draft');
	await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue(
		'Draft notes'
	);
	const stored = await users.admin.from('tasks').select('title').eq('id', task.data.id).single();
	expect(stored.error).toBeNull();
	expect(stored.data?.title).toBe('Original task');
});

test('date-only tasks become overdue after the next local midnight', async ({ browser, users }) => {
	const owner = await users.create('Timezone owner');
	const list = await users.admin
		.from('lists')
		.insert({ owner_id: owner.id, name: 'Timezone list' })
		.select('id')
		.single();
	if (list.error) throw list.error;
	const task = await users.admin
		.from('tasks')
		.insert({ list_id: list.data.id, title: 'Date only', due_on: '2027-01-04' });
	if (task.error) throw task.error;

	const context = await browser.newContext({
		baseURL: 'http://127.0.0.1:4173',
		timezoneId: 'America/Los_Angeles'
	});
	try {
		const page = await context.newPage();
		await page.clock.install({ time: new Date('2027-01-05T07:30:00Z') });
		await users.signIn(page, owner);
		await page.goto(`/lists/${list.data.id}`);
		await expect(page.getByRole('link', { name: 'Date only' })).toBeVisible();
		await expect(page.getByText(/Jan 4/)).toBeVisible();
		await expect(page.getByText(/Overdue/)).toHaveCount(0);
		await page.clock.fastForward('31:00');
		await expect(page.getByText(/Overdue/)).toBeVisible();
	} finally {
		await context.close();
	}
});

test('shows former members and unknown creators without guessing their identities', async ({
	page,
	users
}) => {
	const owner = await users.create('Current member');
	const former = await users.create('Former person');
	const lists = await users.admin
		.from('lists')
		.insert([
			{ owner_id: owner.id, name: 'Task list' },
			{ owner_id: owner.id, name: 'Other shared list' }
		])
		.select('id, name');
	if (lists.error) throw lists.error;
	const list = lists.data.find((item) => item.name === 'Task list')!;
	const shared = lists.data.find((item) => item.name === 'Other shared list')!;
	const membership = await users.admin
		.from('list_members')
		.insert({ list_id: shared.id, user_id: former.id });
	if (membership.error) throw membership.error;
	const tasks = await users.admin.from('tasks').insert([
		{
			list_id: list.id,
			title: 'Former member task',
			created_by: former.id,
			edited_by: former.id,
			edited_at: '2027-01-02T18:00:00Z'
		},
		{ list_id: list.id, title: 'Old task', created_by: null }
	]);
	if (tasks.error) throw tasks.error;

	await users.signIn(page, owner);
	await page.goto(`/lists/${list.id}`);
	await page.getByRole('link', { name: 'Former member task' }).click();
	await expect(page.getByText('Former member', { exact: true })).toHaveCount(2);
	await expect(page.getByText('Former person', { exact: true })).toHaveCount(0);
	await page.getByRole('link', { name: 'Back to list' }).click();
	await page.getByRole('link', { name: 'Old task' }).click();
	await expect(page.getByText('Unknown', { exact: true })).toBeVisible();
	await expect(page.getByText('Not edited yet', { exact: true })).toBeVisible();
});
