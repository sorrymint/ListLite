import { test, expect } from './fixtures';

const origin = 'http://127.0.0.1:4173';

test('anonymous visitors cannot access account settings or delete an account', async ({
	page,
	request
}) => {
	await page.goto(`${origin}/account`);
	await expect(page).toHaveURL(`${origin}/auth`);
	const response = await request.post(`${origin}/auth?/deleteAccount`, {
		headers: { Origin: origin },
		form: {},
		maxRedirects: 0
	});
	expect(response.status()).toBe(401);
});

test('account settings show the signed-in email and navigation', async ({ page, users }) => {
	const user = await users.create('account-info');
	await users.signIn(page, user);
	await page.goto(`${origin}/account`);
	await expect(page.getByRole('heading', { name: 'Account Settings' })).toBeVisible();
	await expect(page.getByText(user.email, { exact: true })).toBeVisible();
	await expect(page.getByLabel('Choose picture')).toBeEnabled();
	await page.reload();
	await expect(page.getByText(user.email, { exact: true })).toBeVisible();
	await page.getByRole('link', { name: 'Back to Lists' }).click();
	await expect(page).toHaveURL(`${origin}/lists`);
});

test('profile picture selection validates, previews and cancels without uploading', async ({
	page,
	users
}) => {
	const user = await users.create('account-picture');
	await users.signIn(page, user);
	await page.goto(`${origin}/account`);
	const picker = page.getByLabel('Choose picture');

	await picker.setInputFiles({
		name: 'not-an-image.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from('not an image')
	});
	await expect(page.getByRole('alert')).toHaveText('Choose a JPEG, PNG, or WebP image.');
	await picker.setInputFiles({
		name: 'large.png',
		mimeType: 'image/png',
		buffer: Buffer.alloc(25 * 1024 * 1024 + 1)
	});
	await expect(page.getByRole('alert')).toHaveText('Choose an image no larger than 25 MiB.');
	await picker.setInputFiles({
		name: 'broken.png',
		mimeType: 'image/png',
		buffer: Buffer.from('not an image')
	});
	await expect(page.getByRole('alert')).toHaveText(
		'This image could not be opened. Choose another image.'
	);

	const png = await page.evaluate(() => {
		const canvas = document.createElement('canvas');
		canvas.width = 400;
		canvas.height = 200;
		return canvas.toDataURL('image/png').split(',')[1];
	});
	const requests: string[] = [];
	page.on('request', (request) => {
		if (request.method() !== 'GET') requests.push(request.url());
	});
	await picker.setInputFiles({
		name: 'picture.png',
		mimeType: 'image/png',
		buffer: Buffer.from(png, 'base64')
	});
	await expect(
		page.getByText('Preview only. Your picture will not be uploaded or saved yet.')
	).toBeVisible();
	await expect(page.getByRole('button', { name: 'Save picture (coming soon)' })).toBeDisabled();
	const image = page.locator('.svelte-easy-crop-image');
	await expect(image).toBeVisible();
	await page.getByRole('button', { name: 'Move left' }).click();
	await expect(image).toHaveAttribute('style', /translate\(-10px, 0px\)/);
	await page.getByLabel('Zoom').fill('2');
	await expect(image).toHaveAttribute('style', /scale\(2\)/);
	await page.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(image).toHaveCount(0);
	expect(requests).toEqual([]);
});

test('unchecked confirmation prevents deletion and leaves account data intact', async ({
	page,
	users
}) => {
	const user = await users.create('account-unchecked');
	const { data: list, error } = await users.admin
		.from('lists')
		.insert({ owner_id: user.id, name: 'Retained list' })
		.select('id')
		.single();
	expect(error).toBeNull();
	await users.signIn(page, user);
	await page.goto(`${origin}/account`);
	const checkbox = page.getByRole('checkbox', { name: /deleting my account is permanent/i });
	await expect(checkbox).not.toBeChecked();
	await page.getByRole('button', { name: 'Delete Account' }).click();
	await expect(checkbox).toBeFocused();
	await expect(page).toHaveURL(`${origin}/account`);
	const { data: account, error: accountError } = await users.admin.auth.admin.getUserById(user.id);
	expect(accountError).toBeNull();
	expect(account.user?.id).toBe(user.id);
	const { data: retained, error: retainedError } = await users.admin
		.from('lists')
		.select('id')
		.eq('id', list!.id);
	expect(retainedError).toBeNull();
	expect(retained).toHaveLength(1);
});

test('deletion with a revoked account reports failure instead of redirecting as a success', async ({
	page,
	users
}) => {
	const user = await users.create('account-revoked');
	await users.signIn(page, user);
	await page.goto(`${origin}/account`);
	const { error } = await users.admin.auth.admin.deleteUser(user.id);
	expect(error).toBeNull();
	await page.getByRole('checkbox', { name: /deleting my account is permanent/i }).check();
	const response = page.waitForResponse(
		(candidate) =>
			candidate.request().method() === 'POST' && candidate.url().includes('?/deleteAccount')
	);
	await page.getByRole('button', { name: 'Delete Account' }).click();
	expect((await response).status()).toBe(401);
	await expect(page.getByText('Not authenticated')).toBeVisible();
});

test('deleting a disposable account clears its session and cascades only its data', async ({
	page,
	users
}) => {
	const user = await users.create('account-delete');
	const other = await users.create('account-other-owner');
	const { data: owned, error: ownedError } = await users.admin
		.from('lists')
		.insert({ owner_id: user.id, name: 'Owned by deleted user' })
		.select('id')
		.single();
	expect(ownedError).toBeNull();
	const { data: shared, error: sharedError } = await users.admin
		.from('lists')
		.insert({ owner_id: other.id, name: 'Other user list' })
		.select('id')
		.single();
	expect(sharedError).toBeNull();
	const { error: memberError } = await users.admin
		.from('list_members')
		.insert({ list_id: shared!.id, user_id: user.id });
	expect(memberError).toBeNull();
	const { data: tasks, error: taskError } = await users.admin
		.from('tasks')
		.insert([
			{ list_id: owned!.id, title: 'Active task', deleted: false, deleted_at: null },
			{
				list_id: owned!.id,
				title: 'Deleted task',
				deleted: true,
				deleted_at: new Date().toISOString()
			}
		])
		.select('id');
	expect(taskError).toBeNull();
	expect(tasks).toHaveLength(2);
	await users.signIn(page, user);
	await page.goto(`${origin}/account`);
	await page.getByRole('checkbox', { name: /deleting my account is permanent/i }).check();
	await page.getByRole('button', { name: 'Delete Account' }).click();
	await expect(page).toHaveURL(`${origin}/auth`);
	await page.goto(`${origin}/account`);
	await expect(page).toHaveURL(`${origin}/auth`);
	const form = page.locator('form[action="?/signIn"]');
	await form.getByLabel('Email address').fill(user.email);
	await form.getByLabel('Password', { exact: true }).fill(user.password);
	await form.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByRole('alert')).toBeVisible();
	await expect(page).toHaveURL(/\/auth/);

	const deletedUser = await users.admin.auth.admin.getUserById(user.id);
	expect(deletedUser.data.user).toBeNull();
	const ownedResult = await users.admin.from('lists').select('id').eq('id', owned!.id);
	expect(ownedResult.error).toBeNull();
	expect(ownedResult.data).toHaveLength(0);
	const taskResult = await users.admin
		.from('tasks')
		.select('id')
		.in(
			'id',
			tasks!.map((task) => task.id)
		);
	expect(taskResult.error).toBeNull();
	expect(taskResult.data).toHaveLength(0);
	const membershipResult = await users.admin
		.from('list_members')
		.select('user_id')
		.eq('list_id', shared!.id)
		.eq('user_id', user.id);
	expect(membershipResult.error).toBeNull();
	expect(membershipResult.data).toHaveLength(0);
	const otherResult = await users.admin.from('lists').select('id').eq('id', shared!.id);
	expect(otherResult.error).toBeNull();
	expect(otherResult.data).toHaveLength(1);
});
