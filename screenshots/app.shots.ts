import { mkdir } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
// These fixtures create throwaway users, delete them afterwards and refuse remote databases.
import { expect, test } from '../tests/e2e/fixtures';

const output = 'src/lib/assets/screenshots';

function daysFromNow(days: number): string {
	const date = new Date();
	date.setDate(date.getDate() + days);
	return date.toLocaleDateString('en-CA');
}

async function capture(page: Page, name: string) {
	await page.waitForLoadState('networkidle');
	const png = await page.screenshot({ animations: 'disabled' });
	await mkdir(output, { recursive: true });
	await sharp(png)
		.resize({ width: 512, withoutEnlargement: true })
		.webp({ quality: 80 })
		.toFile(`${output}/${name}.webp`);
}

test('capture landing page screenshots', async ({ page, users }) => {
	const alex = await users.create('Alex Rivera');
	const sam = await users.create('Sam Chen');

	async function createList(ownerId: string, name: string, memberId?: string): Promise<string> {
		const { data, error } = await users.admin
			.from('lists')
			.insert({ owner_id: ownerId, name })
			.select('id')
			.single();
		if (error) throw error;
		if (memberId) {
			const result = await users.admin
				.from('list_members')
				.insert({ list_id: data.id, user_id: memberId });
			if (result.error) throw result.error;
		}
		return data.id;
	}

	await createList(alex.id, 'Home projects');
	await createList(sam.id, 'Book club', alex.id);
	await createList(alex.id, 'Groceries', sam.id);
	const tripId = await createList(alex.id, 'Weekend camping trip', sam.id);

	// Listed top to bottom: the newest task shows first.
	const tasks = [
		{
			title: 'Reserve the campsite',
			priority: 'high',
			due_on: daysFromNow(2),
			body: '## Booking details\n\n- Two nights, **Friday to Sunday**\n- Ask for a site near the lake\n- Check that campfires are allowed'
		},
		{ title: 'Pack the tent and sleeping bags', priority: 'medium', due_on: daysFromNow(5) },
		{ title: 'Plan meals and snacks', priority: 'medium', due_on: daysFromNow(6) },
		{ title: 'Download offline maps', priority: 'low' },
		{ title: 'Check the weather', priority: 'low', is_complete: true }
	];
	const { error } = await users.admin.from('tasks').insert(
		tasks.map((task, index) => ({
			list_id: tripId,
			created_by: index % 2 ? sam.id : alex.id,
			created_at: new Date(Date.now() - (index + 1) * 60_000).toISOString(),
			body: '',
			due_on: null,
			is_complete: false,
			...task
		}))
	);
	if (error) throw error;

	await users.signIn(page, alex);
	await expect(page.getByRole('link', { name: 'Weekend camping trip' })).toBeVisible();
	await capture(page, 'dashboard');

	await page.goto(`/lists/${tripId}`);
	await expect(page.getByRole('link', { name: 'Reserve the campsite' })).toBeVisible();
	await capture(page, 'list');

	await page.getByRole('link', { name: 'Reserve the campsite' }).click();
	await expect(page.getByLabel('Task Title')).toBeEnabled();
	await page.getByRole('button', { name: 'Preview' }).click();
	// The description starts below the fold on a phone, so bring all of it into view.
	await page.getByText('Check that campfires are allowed').scrollIntoViewIfNeeded();
	await expect(page.getByRole('heading', { name: 'Booking details' })).toBeInViewport();
	await capture(page, 'task');
});
