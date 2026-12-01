import { createHash, randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { test, expect } from './fixtures';

const origin = 'http://127.0.0.1:4173';
const url = (path: string) => `${origin}${path}`;

async function setupInvite(
	admin: SupabaseClient,
	ownerId: string,
	options: { expires_at?: string; revoked_at?: string } = {}
) {
	const { data: list, error: listError } = await admin
		.from('lists')
		.insert({ owner_id: ownerId, name: 'Invitation browser list' })
		.select()
		.single();
	expect(listError).toBeNull();
	const token = randomBytes(32).toString('hex');
	const { error } = await admin.from('invitations').insert({
		list_id: list!.id,
		invited_by: ownerId,
		token_hash: createHash('sha256').update(token).digest('hex'),
		expires_at: new Date(Date.now() + 86400000).toISOString(),
		...options
	});
	expect(error).toBeNull();
	return { list: list!, token };
}

async function membership(admin: SupabaseClient, listId: string, userId: string) {
	const { data, error } = await admin
		.from('list_members')
		.select('user_id')
		.eq('list_id', listId)
		.eq('user_id', userId);
	expect(error).toBeNull();
	return data!;
}

test('preview, accept and persist a reusable invitation across users', async ({
	browser,
	page,
	users
}) => {
	const owner = await users.create('invite-owner');
	const first = await users.create('invite-first');
	const second = await users.create('invite-second');
	const { list, token } = await setupInvite(users.admin, owner.id);
	await users.signIn(page, first);
	await page.goto(url(`/invite/${token}`));
	await expect(page.getByRole('heading', { name: "You're invited!" })).toBeVisible();
	await expect(page.getByText('Invitation browser list', { exact: true })).toBeVisible();
	expect(await membership(users.admin, list.id, first.id)).toHaveLength(0);
	await page.getByRole('button', { name: 'Accept invitation' }).click();
	await expect(page).toHaveURL(url(`/lists/${list.id}`));
	expect(await membership(users.admin, list.id, first.id)).toHaveLength(1);
	await page.reload();
	await expect(page.getByText('Invitation browser list').first()).toBeVisible();
	await page.goto(url('/lists'));
	await page.reload();
	await expect(page.getByRole('link', { name: 'Invitation browser list' })).toBeVisible();
	await expect(page.getByText('Shared list')).toBeVisible();
	await page.goto(url(`/invite/${token}`));
	await expect(page).toHaveURL(url(`/lists/${list.id}`));
	expect(await membership(users.admin, list.id, first.id)).toHaveLength(1);

	const context = await browser.newContext({ baseURL: origin });
	const secondPage = await context.newPage();
	await users.signIn(secondPage, second);
	await secondPage.goto(url(`/invite/${token}`));
	await secondPage.getByRole('button', { name: 'Accept invitation' }).click();
	await expect(secondPage).toHaveURL(url(`/lists/${list.id}`));
	expect(await membership(users.admin, list.id, second.id)).toHaveLength(1);
	await secondPage.goto(url('/lists'));
	await secondPage.reload();
	await expect(secondPage.getByRole('link', { name: 'Invitation browser list' })).toBeVisible();
	await context.close();
});

test('skip leaves membership and invitation unchanged; owner goes directly to list', async ({
	browser,
	page,
	users
}) => {
	const owner = await users.create('invite-skip-owner');
	const recipient = await users.create('invite-skip-recipient');
	const { list, token } = await setupInvite(users.admin, owner.id);
	await users.signIn(page, recipient);
	await page.goto(url(`/invite/${token}`));
	await page.getByRole('link', { name: 'Skip for now' }).click();
	await expect(page).toHaveURL(url('/lists'));
	expect(await membership(users.admin, list.id, recipient.id)).toHaveLength(0);
	await page.goto(url(`/invite/${token}`));
	await expect(page.getByRole('button', { name: 'Accept invitation' })).toBeVisible();
	const context = await browser.newContext({ baseURL: origin });
	const ownerPage = await context.newPage();
	await users.signIn(ownerPage, owner);
	await ownerPage.goto(url(`/invite/${token}`));
	await expect(ownerPage).toHaveURL(url(`/lists/${list.id}`));
	expect(await membership(users.admin, list.id, owner.id)).toHaveLength(0);
	await context.close();
});

test('invalid, expired, revoked and deleted-list links never grant membership', async ({
	page,
	users
}) => {
	const owner = await users.create('invite-invalid-owner');
	const recipient = await users.create('invite-invalid-recipient');
	const expired = await setupInvite(users.admin, owner.id, {
		expires_at: new Date(Date.now() - 60000).toISOString()
	});
	const revoked = await setupInvite(users.admin, owner.id, {
		revoked_at: new Date().toISOString()
	});
	const deleted = await setupInvite(users.admin, owner.id);
	const { error } = await users.admin.from('lists').delete().eq('id', deleted.list.id);
	expect(error).toBeNull();
	await users.signIn(page, recipient);
	for (const token of ['not-a-real-invitation', expired.token, revoked.token, deleted.token]) {
		const response = await page.goto(url(`/invite/${token}`));
		expect(response?.status()).toBe(404);
		await expect(page.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0);
	}
	expect(await membership(users.admin, expired.list.id, recipient.id)).toHaveLength(0);
	expect(await membership(users.admin, revoked.list.id, recipient.id)).toHaveLength(0);
});

for (const invalidation of ['revoked', 'expired', 'deleted-list'] as const) {
	test(`${invalidation} after preview reports failure and does not join`, async ({
		page,
		users
	}) => {
		const owner = await users.create('invite-race-owner');
		const recipient = await users.create('invite-race-recipient');
		const { list, token } = await setupInvite(users.admin, owner.id);
		await users.signIn(page, recipient);
		await page.goto(url(`/invite/${token}`));
		await expect(page.getByText('Invitation browser list', { exact: true })).toBeVisible();
		if (invalidation === 'deleted-list') {
			const { error } = await users.admin.from('lists').delete().eq('id', list.id);
			expect(error).toBeNull();
		} else {
			const change =
				invalidation === 'revoked'
					? { revoked_at: new Date().toISOString() }
					: { expires_at: new Date(Date.now() - 60000).toISOString() };
			const { error } = await users.admin
				.from('invitations')
				.update(change)
				.eq('token_hash', createHash('sha256').update(token).digest('hex'));
			expect(error).toBeNull();
		}
		await page.getByRole('button', { name: 'Accept invitation' }).click();
		await expect(page.getByText('Could not accept invitation. Please try again.')).toBeVisible();
		await expect(page).toHaveURL(url(`/invite/${token}`));
		expect(await membership(users.admin, list.id, recipient.id)).toHaveLength(0);
	});
}

test('invitation acceptance failures are announced accessibly', async ({ page, users }) => {
	const owner = await users.create('invite-alert-owner');
	const recipient = await users.create('invite-alert-recipient');
	const { token } = await setupInvite(users.admin, owner.id);
	await users.signIn(page, recipient);
	await page.goto(url(`/invite/${token}`));
	const { error } = await users.admin
		.from('invitations')
		.update({ revoked_at: new Date().toISOString() })
		.eq('token_hash', createHash('sha256').update(token).digest('hex'));
	if (error) throw error;
	await page.getByRole('button', { name: 'Accept invitation' }).click();
	await expect(page.getByRole('alert')).toContainText('Could not accept invitation');
});

test('anonymous sign-in returns to the intended invitation', async ({ page, users }) => {
	const owner = await users.create('invite-signin-owner');
	const recipient = await users.create('invite-signin-recipient');
	const { list, token } = await setupInvite(users.admin, owner.id);
	await page.goto(url(`/invite/${token}`));
	expect(new URL(page.url()).pathname).toBe('/auth');
	expect(new URL(page.url()).searchParams.get('redirectTo')).toBe(`/invite/${token}`);
	await page.locator('#sign-in-email').fill(recipient.email);
	await page.locator('#sign-in-password').fill(recipient.password);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await expect(page).toHaveURL(url(`/invite/${token}`));
	await expect(page.getByRole('button', { name: 'Accept invitation' })).toBeVisible();
	await page.getByRole('button', { name: 'Accept invitation' }).click();
	await expect(page).toHaveURL(url(`/lists/${list.id}`));
	expect(await membership(users.admin, list.id, recipient.id)).toHaveLength(1);
});

test('anonymous signup returns to the intended invitation when confirmation is disabled', async ({
	page,
	users
}) => {
	test.skip(
		process.env.E2E_CONFIRM_EMAIL === '1',
		'Requires email confirmation disabled (E2E_CONFIRM_EMAIL is not 1).'
	);
	const owner = await users.create('invite-signup-owner');
	const { list, token } = await setupInvite(users.admin, owner.id);
	const email = users.email('invite-signup');
	await page.goto(url(`/invite/${token}`));
	expect(new URL(page.url()).searchParams.get('redirectTo')).toBe(`/invite/${token}`);
	await page.locator('#sign-up-display-name').fill('Invite signup');
	await page.locator('#sign-up-email').fill(email);
	await page.locator('#sign-up-password').fill('Unique-test-password-2026!');
	await page.locator('#sign-up-confirm-password').fill('Unique-test-password-2026!');
	await page.getByRole('button', { name: 'Create account' }).click();
	await expect(page).toHaveURL(url(`/invite/${token}`));
	await expect(page.getByRole('button', { name: 'Accept invitation' })).toBeVisible();
	await page.getByRole('button', { name: 'Accept invitation' }).click();
	await expect(page).toHaveURL(url(`/lists/${list.id}`));
	await page.goto(url('/lists'));
	await page.reload();
	await expect(page.getByRole('link', { name: 'Invitation browser list' })).toBeVisible();
});
