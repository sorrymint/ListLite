import { expect, test } from '@playwright/test';

test('the page icon and web app manifest are available', async ({ page, request }) => {
	await page.goto('/auth');
	const icon = await page.locator('link[rel="icon"]').getAttribute('href');
	expect(icon).toBeTruthy();
	const iconResponse = await request.get(new URL(icon!, page.url()).toString());
	expect(iconResponse.ok()).toBe(true);

	const manifest = await page.locator('link[rel="manifest"]').getAttribute('href');
	expect(manifest).toBeTruthy();
	const manifestResponse = await request.get(new URL(manifest!, page.url()).toString());
	expect(manifestResponse.ok()).toBe(true);
	expect(await manifestResponse.json()).toMatchObject({ name: expect.any(String) });
});
