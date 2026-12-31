import { createHash, randomBytes } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';

const origin = 'http://127.0.0.1:4173';
const confirmationEnabled = process.env.E2E_CONFIRM_EMAIL === '1';
const tokenHashRecovery = process.env.E2E_TOKEN_HASH_RECOVERY === '1';
const password = 'Test-password-123!';

async function signIn(page: Page, email: string, value: string) {
	const form = page.locator('form[action="?/signIn"]');
	await form.getByLabel('Email address').fill(email);
	await form.getByLabel('Password', { exact: true }).fill(value);
	await form.getByRole('button', { name: 'Sign in' }).click();
}

async function signUp(page: Page, email: string, name: string, value = password) {
	const form = page.locator('form[action="?/signUp"]');
	await form.getByLabel('Display name').fill(name);
	await form.getByLabel('Email address').fill(email);
	await form.getByLabel('Password', { exact: true }).fill(value);
	await form.getByLabel('Confirm password').fill(value);
	await form.getByRole('button', { name: 'Create account' }).click();
}

// Search by this test's unique recipient, never enumerate or delete the shared mailbox.
async function emailLink(request: APIRequestContext, email: string): Promise<string> {
	let messageId = '';
	await expect
		.poll(
			async () => {
				const response = await request.get('http://127.0.0.1:54324/api/v1/search', {
					params: { query: `to:${email}` }
				});
				if (!response.ok()) return '';
				const data = await response.json();
				messageId = data.messages?.find((message: { To?: { Address: string }[] }) =>
					message.To?.some((recipient) => recipient.Address.toLowerCase() === email.toLowerCase())
				)?.ID;
				return messageId ?? '';
			},
			{ timeout: 15_000 }
		)
		.not.toBe('');
	const response = await request.get(`http://127.0.0.1:54324/api/v1/message/${messageId}`);
	expect(response.ok()).toBeTruthy();
	const message = await response.json();
	expect(
		message.To.some(
			(recipient: { Address: string }) => recipient.Address.toLowerCase() === email.toLowerCase()
		)
	).toBeTruthy();
	const match = String(message.HTML).match(/href=["']([^"']+)["']/i);
	expect(match, 'Expected a link in the email addressed to the test user').not.toBeNull();
	return match![1].replaceAll('&amp;', '&');
}

async function requestReset(page: Page, email: string) {
	await page.goto(`${origin}/auth/forgot-password`);
	await page.getByLabel('Email address').fill(email);
	await page.getByRole('button', { name: 'Send reset link' }).click();
	await expect(page.getByRole('status')).toHaveText(
		'If an account exists for that email, a reset link has been sent.'
	);
}

test('entry depends on session, persists on reload and sign-out protects pages', async ({
	page,
	users
}) => {
	await page.goto(origin);
	await expect(page).toHaveURL(`${origin}/`);
	await expect(page.getByRole('link', { name: 'Sign In' })).toBeVisible();
	const user = await users.create('entry');
	await users.signIn(page, user);
	await page.goto(origin);
	await expect(page).toHaveURL(`${origin}/lists`);
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Create a new list' })).toBeVisible();
	await page.goto(`${origin}/auth`);
	await expect(page).toHaveURL(`${origin}/lists`);
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page).toHaveURL(`${origin}/`);
	await page.goto(`${origin}/lists`);
	await expect(page).toHaveURL(`${origin}/auth`);
});

test('authentication handles external redirect destinations without a server error', async ({
	page,
	users
}) => {
	const user = await users.create('external-redirect');
	await users.signIn(page, user);
	for (const destination of [
		'https://example.invalid/',
		'//example.invalid/',
		'/\\example.invalid/',
		'/\t/example.invalid/',
		'/%2e%2e//example.invalid/'
	]) {
		const signInResponse = await page.request.post(`${origin}/auth?/signIn`, {
			headers: { Origin: origin, Accept: 'text/html' },
			form: { email: user.email, password: user.password, redirectTo: destination },
			maxRedirects: 0
		});
		const url = new URL('/auth', origin);
		url.searchParams.set('redirectTo', destination);
		const loadResponse = await page.request.get(url.toString(), { maxRedirects: 0 });
		for (const [label, response] of [
			['sign-in', signInResponse],
			['signed-in visit', loadResponse]
		] as const) {
			expect.soft([303, 400], `${label}: ${destination}`).toContain(response.status());
			if (response.status() === 303) {
				const location = response.headers().location;
				expect(location).toBeTruthy();
				expect.soft(new URL(location, origin).origin, `${label}: ${destination}`).toBe(origin);
			}
		}
	}
});

test('signup ignores an external redirect destination', async ({ request, users }) => {
	test.skip(confirmationEnabled, 'Requires email confirmation disabled.');
	const response = await request.post(`${origin}/auth?/signUp`, {
		headers: { Origin: origin, Accept: 'text/html' },
		form: {
			email: users.email('external-signup-redirect'),
			password,
			confirmPassword: password,
			displayName: 'Redirect test',
			redirectTo: '//example.invalid/'
		},
		maxRedirects: 0
	});
	expect(response.status()).toBe(303);
	expect(response.headers().location).toBe('/lists');
});

test('sign-in validates required fields and rejects invalid credentials', async ({
	page,
	users
}) => {
	const user = await users.create('login');
	await page.goto(`${origin}/auth`);
	const form = page.locator('form[action="?/signIn"]');
	await form.getByRole('button', { name: 'Sign in' }).click();
	expect(
		await form
			.getByLabel('Email address')
			.evaluate((input: HTMLInputElement) => input.validity.valueMissing)
	).toBe(true);
	await form.getByLabel('Email address').fill(user.email);
	await form.getByRole('button', { name: 'Sign in' }).click();
	expect(
		await form
			.getByLabel('Password', { exact: true })
			.evaluate((input: HTMLInputElement) => input.validity.valueMissing)
	).toBe(true);
	await signIn(page, user.email, 'wrong-password-123');
	await expect(page.getByRole('alert')).toBeVisible();
	await expect(page.getByRole('status')).toHaveCount(0);
	await expect(page).toHaveURL(/\/auth/);
	await signIn(page, user.email, user.password);
	await expect(page).toHaveURL(`${origin}/lists`);
});

test('signup validates matching passwords and toggles password visibility', async ({
	page,
	users
}) => {
	await page.goto(`${origin}/auth`);
	const form = page.locator('form[action="?/signUp"]');
	await form.getByLabel('Display name').fill('Test user');
	await form.getByLabel('Email address').fill(users.email('mismatch'));
	await form.getByLabel('Password', { exact: true }).fill(password);
	await form.getByLabel('Confirm password').fill('different-password');
	await form.getByRole('button', { name: 'Create account' }).click();
	await expect(page.getByRole('alert')).toHaveText('Passwords do not match.');
	await expect(form.getByLabel('Confirm password')).toHaveAttribute('aria-invalid', 'true');
	await form.getByRole('button', { name: 'Show all passwords' }).first().click();
	await expect(form.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
	await expect(form.getByLabel('Confirm password')).toHaveAttribute('type', 'text');
	await expect(page.locator('#sign-in-password')).toHaveAttribute('type', 'text');
	await form.getByRole('button', { name: 'Hide all passwords' }).first().click();
	await expect(page.locator('#sign-in-password')).toHaveAttribute('type', 'password');
	await expect(form.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password');
	await expect(form.getByLabel('Confirm password')).toHaveAttribute('type', 'password');
});

test('signup requires each field and reports backend password policy errors', async ({
	page,
	users
}) => {
	await page.goto(`${origin}/auth`);
	const form = page.locator('form[action="?/signUp"]');
	const name = form.getByLabel('Display name');
	const email = form.getByLabel('Email address');
	const first = form.getByLabel('Password', { exact: true });
	const confirm = form.getByLabel('Confirm password');
	const submit = form.getByRole('button', { name: 'Create account' });
	await submit.click();
	expect(await name.evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true);
	await name.fill('Required fields');
	await submit.click();
	expect(await email.evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true);
	await email.fill(users.email('signup-weak-password'));
	await submit.click();
	expect(await first.evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true);
	await first.fill('short');
	await submit.click();
	expect(await confirm.evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(
		true
	);
	await confirm.fill('short');
	await submit.click();
	await expect(page.getByRole('alert')).toBeVisible();
	await expect(page.getByRole('status')).toHaveCount(0);
	await expect(page).toHaveURL(/\/auth/);
});

test('signup enforces required fields and display name boundaries on the server', async ({
	request,
	users
}) => {
	for (const { form, message } of [
		{
			form: { email: '', password, confirmPassword: password, displayName: 'Name' },
			message: 'Enter your email and password.'
		},
		{
			form: {
				email: users.email('missing-password'),
				password: '',
				confirmPassword: '',
				displayName: 'Name'
			},
			message: 'Enter your email and password.'
		},
		{
			form: {
				email: users.email('blank-name'),
				password,
				confirmPassword: password,
				displayName: '   '
			},
			message: 'Enter a display name of up to 100 characters.'
		},
		{
			form: {
				email: users.email('long-name'),
				password,
				confirmPassword: password,
				displayName: 'x'.repeat(101)
			},
			message: 'Enter a display name of up to 100 characters.'
		}
	]) {
		const response = await request.post(`${origin}/auth?/signUp`, {
			headers: { Origin: origin, Accept: 'text/html' },
			form,
			maxRedirects: 0
		});
		expect(response.status()).toBe(400);
		expect(await response.text()).toContain(message);
	}
});

test('direct signup rejects mismatched confirmation', async ({ request, users }) => {
	const email = users.email('direct-mismatch');
	const response = await request.post(`${origin}/auth?/signUp`, {
		headers: { Origin: origin, Accept: 'text/html' },
		form: { email, password, confirmPassword: 'different-password', displayName: 'Mismatch' },
		maxRedirects: 0
	});
	expect(response.status()).toBe(400);
	expect(await response.text()).toContain('Passwords do not match.');
});

test('signup creates a session and a boundary-length profile; duplicate is rejected', async ({
	page,
	users
}) => {
	test.skip(
		confirmationEnabled,
		'Requires email confirmation disabled (E2E_CONFIRM_EMAIL is not 1).'
	);
	const email = users.email('signup');
	const name = randomBytes(16).toString('hex').padEnd(100, 'x');
	await page.goto(`${origin}/auth`);
	await signUp(page, email, name);
	await expect(page).toHaveURL(`${origin}/lists`);
	const { data, error } = await users.admin
		.from('profiles')
		.select('id, display_name')
		.eq('display_name', name);
	expect(error).toBeNull();
	expect(data).toHaveLength(1);
	const { data: account, error: accountError } = await users.admin.auth.admin.getUserById(
		data![0].id
	);
	expect(accountError).toBeNull();
	expect(account.user?.email).toBe(email);
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page).toHaveURL(`${origin}/`);
	await page.goto(`${origin}/auth`);
	await signUp(page, email, 'Duplicate');
	await expect(page.getByRole('alert')).toBeVisible();
	await expect(page).toHaveURL(/\/auth/);
});

test('signup trims whitespace from display name before persisting the profile', async ({
	page,
	users
}) => {
	test.skip(
		confirmationEnabled,
		'Requires email confirmation disabled (E2E_CONFIRM_EMAIL is not 1).'
	);
	const email = users.email('trimmed-name');
	const name = `Trimmed ${randomBytes(8).toString('hex')}`;
	await page.goto(`${origin}/auth`);
	await signUp(page, email, `  ${name}  `);
	await expect(page).toHaveURL(`${origin}/lists`);
	const { data, error } = await users.admin
		.from('profiles')
		.select('display_name')
		.eq('display_name', name);
	expect(error).toBeNull();
	expect(data).toEqual([{ display_name: name }]);
});

test('signup accepts a one-character display name and trims email', async ({ page, users }) => {
	test.skip(
		confirmationEnabled,
		'Requires email confirmation disabled (E2E_CONFIRM_EMAIL is not 1).'
	);
	const email = users.email('one-character-name');
	const response = await page.request.post(`${origin}/auth?/signUp`, {
		headers: { Origin: origin, Accept: 'text/html' },
		form: { email: `  ${email}  `, password, confirmPassword: password, displayName: ' x ' },
		maxRedirects: 0
	});
	expect(response.status()).toBe(303);
	await page.goto(`${origin}/account`);
	await expect(page.getByText(email, { exact: true })).toBeVisible();
});

test('confirmation email verifies in signup browser, signs out and cannot be reused', async ({
	page,
	request,
	users
}) => {
	test.skip(!confirmationEnabled, 'Requires confirmation-enabled Supabase (E2E_CONFIRM_EMAIL=1).');
	const email = users.email('confirmation');
	await page.goto(`${origin}/auth`);
	await signUp(page, email, 'Confirmation User');
	await expect(page.getByRole('status')).toContainText('confirmation link');
	await signIn(page, email, password);
	await expect(page.getByRole('alert')).toBeVisible();
	const link = await emailLink(request, email);
	await page.goto(link);
	await expect(page).toHaveURL(`${origin}/auth`);
	await page.goto(`${origin}/lists`);
	await expect(page).toHaveURL(`${origin}/auth`);
	await signIn(page, email, password);
	await expect(page).toHaveURL(`${origin}/lists`);
	await page.getByRole('button', { name: 'Sign out' }).click();
	await page.goto(link);
	await expect(page.getByText(/invalid|expired|error|could not/i).first()).toBeVisible();
	await page.goto(`${origin}/lists`);
	await expect(page).toHaveURL(`${origin}/auth`);
});

test('callback rejects missing and invalid codes without a session', async ({ page }) => {
	for (const suffix of ['', '?code=invalid-or-expired']) {
		const response = await page.goto(`${origin}/auth/callback${suffix}`);
		expect(response?.status()).toBe(400);
		await expect(page.getByText(/missing|could not/i).first()).toBeVisible();
		await page.goto(`${origin}/lists`);
		await expect(page).toHaveURL(`${origin}/auth`);
	}
});

for (const mode of ['sign in', 'sign up'] as const) {
	test(`invitation destination survives ${mode}`, async ({ page, users }) => {
		test.skip(
			mode === 'sign up' && confirmationEnabled,
			'Immediate signup requires confirmation disabled.'
		);
		const owner = await users.create(`invite-owner-${mode}`);
		const guest = mode === 'sign in' ? await users.create('invite-guest') : null;
		const token = randomBytes(32).toString('hex');
		const { data: list, error: listError } = await users.admin
			.from('lists')
			.insert({ owner_id: owner.id, name: 'Invitation destination' })
			.select('id')
			.single();
		expect(listError).toBeNull();
		const { error } = await users.admin.from('invitations').insert({
			list_id: list!.id,
			invited_by: owner.id,
			token_hash: createHash('sha256').update(token).digest('hex'),
			expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString()
		});
		expect(error).toBeNull();
		await page.goto(`${origin}/invite/${token}`);
		await expect(page).toHaveURL(/\/auth\?redirectTo=/);
		if (guest) await signIn(page, guest.email, guest.password);
		else await signUp(page, users.email('invite-signup'), 'Invited User');
		await expect(page).toHaveURL(`${origin}/invite/${token}`);
		await expect(page.getByText('Invitation destination')).toBeVisible();
	});
}

test('forgot password is non-enumerating and validates email', async ({ page, request, users }) => {
	const user = await users.create('forgot');
	await page.goto(`${origin}/auth`);
	await page.getByRole('link', { name: 'Forgot password?' }).click();
	await page.getByRole('button', { name: 'Send reset link' }).click();
	expect(
		await page
			.getByLabel('Email address')
			.evaluate((input: HTMLInputElement) => input.validity.valueMissing)
	).toBe(true);
	await page.getByLabel('Email address').fill('invalid');
	expect(
		await page
			.getByLabel('Email address')
			.evaluate((input: HTMLInputElement) => input.validity.typeMismatch)
	).toBe(true);
	await page.getByRole('button', { name: 'Send reset link' }).click();
	await expect(page.getByRole('status')).toHaveCount(0);
	const missing = await request.post(`${origin}/auth/forgot-password`, {
		headers: { Origin: origin },
		form: { email: '  ' }
	});
	expect(missing.status()).toBe(400);
	await requestReset(page, user.email);
	await requestReset(page, users.email('unknown'));
	await page.getByRole('link', { name: 'Back to sign in' }).click();
	await expect(page).toHaveURL(`${origin}/auth`);
});

test('invalid recovery links, expired sessions and cross-origin submissions are rejected', async ({
	page,
	request
}) => {
	let response = await page.goto(`${origin}/auth/reset-password`);
	expect(response?.headers()['referrer-policy']).toBe('strict-origin');
	await expect(page.getByRole('link', { name: 'Request a new reset link' })).toBeVisible();
	response = await page.goto(`${origin}/auth/reset-password?code=invalid-or-expired`);
	expect(response?.status()).toBe(400);
	response = await page.goto(`${origin}/auth/reset-password?token_hash=invalid-or-expired`);
	expect(response?.headers()['referrer-policy']).toBe('strict-origin');
	await page.getByRole('button', { name: 'Confirm reset' }).click();
	await expect(page.getByRole('alert')).toContainText(/invalid|expired/i);
	await expect(page.getByRole('link', { name: 'Request a new reset link' })).toBeVisible();
	const expired = await request.post(`${origin}/auth/reset-password?/update`, {
		headers: { Origin: origin },
		form: { password, confirmPassword: password }
	});
	expect(expired.status()).toBe(401);
	for (const action of ['verify', 'update']) {
		const crossOrigin = await request.post(`${origin}/auth/reset-password?/${action}`, {
			headers: { Origin: 'https://attacker.example' },
			form: { tokenHash: 'invalid', password, confirmPassword: password }
		});
		expect(crossOrigin.status()).toBe(403);
	}
});

test('an invalid recovery code offers a way to request a new link', async ({ page }) => {
	const response = await page.goto(`${origin}/auth/reset-password?code=invalid-or-expired`);
	expect(response?.status()).toBe(400);
	await expect(page.getByText(/could not verify/i)).toBeVisible();
	await expect(page.getByRole('link', { name: 'Request a new reset link' })).toBeVisible();
});

test('recovery session expiry offers a new link rather than updating a password', async ({
	page,
	users
}) => {
	const user = await users.create('expired-recovery-session');
	await page.goto(`${origin}/auth`);
	await signIn(page, user.email, user.password);
	await page.goto(`${origin}/auth/reset-password`);
	await expect(page.getByLabel('New password', { exact: true })).toBeVisible();
	await page.getByLabel('New password', { exact: true }).fill('New-password-456!');
	await page.getByLabel('Confirm new password').fill('New-password-456!');
	await page.context().clearCookies();
	await page.getByRole('button', { name: 'Update password' }).click();
	await expect(page.getByRole('alert')).toContainText('session has expired');
	await expect(page.getByRole('link', { name: 'Request a new reset link' })).toBeVisible();
	await page.goto(`${origin}/auth`);
	await signIn(page, user.email, user.password);
	await expect(page).toHaveURL(`${origin}/lists`);
});

test('PKCE recovery changes password, clears the session and rejects reuse', async ({
	page,
	request,
	users
}) => {
	test.skip(
		tokenHashRecovery,
		'Default PKCE email required; E2E_TOKEN_HASH_RECOVERY=1 uses the optional template.'
	);
	const user = await users.create('recovery');
	await requestReset(page, user.email);
	const link = await emailLink(request, user.email);
	await page.goto(link);
	await expect(page).toHaveURL(`${origin}/auth/reset-password`);
	const newPassword = 'New-password-456!';
	const first = page.getByLabel('New password', { exact: true });
	const confirm = page.getByLabel('Confirm new password');
	await page.getByRole('button', { name: 'Update password' }).click();
	expect(await first.evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true);
	await first.fill(newPassword);
	await page.getByRole('button', { name: 'Update password' }).click();
	expect(await confirm.evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(
		true
	);
	await confirm.fill('mismatch');
	await page.getByRole('button', { name: 'Show passwords' }).first().click();
	await expect(first).toHaveAttribute('type', 'text');
	await page.getByRole('button', { name: 'Hide passwords' }).first().click();
	await expect(confirm).toHaveAttribute('type', 'password');
	await page.getByRole('button', { name: 'Update password' }).click();
	await expect(page.getByRole('alert')).toHaveText('Passwords do not match.');
	await first.fill('short');
	await confirm.fill('short');
	await page.getByRole('button', { name: 'Update password' }).click();
	await expect(page.getByRole('alert')).toBeVisible();
	await first.fill(newPassword);
	await confirm.fill(newPassword);
	await page.getByRole('button', { name: 'Update password' }).click();
	await expect(page).toHaveURL(`${origin}/auth?password=updated`);
	await expect(page.getByRole('status')).toContainText('password has been updated');
	await page.goto(`${origin}/lists`);
	await expect(page).toHaveURL(`${origin}/auth`);
	await signIn(page, user.email, user.password);
	await expect(page.getByRole('alert')).toBeVisible();
	await signIn(page, user.email, newPassword);
	await expect(page).toHaveURL(`${origin}/lists`);
	await page.getByRole('button', { name: 'Sign out' }).click();
	await page.goto(link);
	await expect(page.getByText(/invalid|expired|error|could not/i).first()).toBeVisible();
	await page.goto(`${origin}/lists`);
	await expect(page).toHaveURL(`${origin}/auth`);
});

test('optional token-hash recovery works in a different browser and removes the token', async ({
	page,
	browser,
	request,
	users
}) => {
	test.skip(
		!tokenHashRecovery,
		'Requires the optional recovery template (E2E_TOKEN_HASH_RECOVERY=1).'
	);
	const user = await users.create('token-hash');
	await requestReset(page, user.email);
	const link = await emailLink(request, user.email);
	const context = await browser.newContext();
	try {
		const other = await context.newPage();
		await other.goto(link);
		await expect(other.getByRole('button', { name: 'Confirm reset' })).toBeVisible();
		await other.getByRole('button', { name: 'Confirm reset' }).click();
		await expect(other).toHaveURL(`${origin}/auth/reset-password`);
		await expect(other.getByLabel('New password', { exact: true })).toBeVisible();
	} finally {
		await context.close();
	}
	const reuseContext = await browser.newContext();
	try {
		const reuse = await reuseContext.newPage();
		await reuse.goto(link);
		await reuse.getByRole('button', { name: 'Confirm reset' }).click();
		await expect(reuse.getByRole('alert')).toContainText(/invalid|expired/i);
		await expect(reuse.getByRole('link', { name: 'Request a new reset link' })).toBeVisible();
		await reuse.goto(`${origin}/lists`);
		await expect(reuse).toHaveURL(`${origin}/auth`);
	} finally {
		await reuseContext.close();
	}
});
