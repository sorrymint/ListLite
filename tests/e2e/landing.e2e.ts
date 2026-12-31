import { expect, test } from '@playwright/test';

test('signed-out visitors can load and reload the landing page and reach sign-in', async ({
	page
}) => {
	for (const name of ['Sign In', 'Sign Up']) {
		await page.goto('/');
		await page.reload();
		await expect(page).toHaveURL('/');
		await page.getByRole('link', { name }).click();
		await expect(page).toHaveURL('/auth');
	}
});

test('the first screenshot is rendered and prioritized without JavaScript', async ({
	browser,
	baseURL
}) => {
	const page = await browser.newPage({ javaScriptEnabled: false, baseURL });
	try {
		await page.goto('/');
		const image = page.getByRole('img', { name: /^Lists dashboard/ });
		await expect(image).toBeVisible();
		await expect(image).toHaveAttribute('loading', 'eager');
		await expect(image).toHaveAttribute('fetchpriority', 'high');
		await expect(image.locator('xpath=..').locator('source').first()).toHaveAttribute(
			'sizes',
			/384px/
		);
		await expect
			.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
			.toBeGreaterThan(0);
	} finally {
		await page.close();
	}
});

test('the carousel wraps and jumps between slides from the keyboard', async ({ page }) => {
	await page.goto('/', { waitUntil: 'networkidle' });
	const carousel = page.getByRole('group', { name: 'App screenshots' });
	const names = [/^Lists dashboard/, /^Camping trip task list/, /^Task editor/];
	const slide = (number: number) => carousel.getByRole('img', { name: names[number - 1] });

	await carousel.getByRole('button', { name: 'Previous' }).press('Enter');
	await expect(slide(3)).toBeVisible();
	await carousel.getByRole('button', { name: 'Next' }).press('Enter');
	await expect(slide(1)).toBeVisible();
	await carousel.getByRole('button', { name: 'Show slide 2' }).press('Space');
	await expect(slide(2)).toBeVisible();
	await expect(slide(2)).toHaveAttribute('loading', 'lazy');
	await expect(slide(2)).not.toHaveAttribute('fetchpriority', 'high');
	// The picture sources must change with the slide, not only the alt text.
	await expect
		.poll(() => slide(2).evaluate((image: HTMLImageElement) => image.currentSrc))
		.toContain('/list.');
	await expect(carousel.getByRole('button', { name: 'Show slide 2' })).toHaveAttribute(
		'aria-current',
		'true'
	);
});

test('the architecture diagram uses the available width on desktop and mobile', async ({
	page
}) => {
	for (const { width, minimumDiagramWidth } of [
		{ width: 1280, minimumDiagramWidth: 850 },
		{ width: 320, minimumDiagramWidth: 200 }
	]) {
		await page.setViewportSize({ width, height: 800 });
		await page.goto('/');
		const image = page.getByRole('img', { name: 'App architecture overview' }).locator('img');
		await expect(image).toBeVisible();
		expect(
			await image.evaluate((element: HTMLImageElement) => element.naturalWidth)
		).toBeGreaterThan(0);
		expect(
			await image.evaluate((element) => element.getBoundingClientRect().width)
		).toBeGreaterThan(minimumDiagramWidth);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			width
		);
	}
});

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
	test(`carousel transitions respect ${reducedMotion} motion`, async ({ page }) => {
		await page.emulateMedia({ reducedMotion });
		await page.goto('/', { waitUntil: 'networkidle' });
		const carousel = page.getByRole('group', { name: 'App screenshots' });
		const runningAnimations = await carousel.evaluate(async (element) => {
			const next = element.querySelector<HTMLButtonElement>('[aria-label="Next"]');
			if (!next) throw new Error('Carousel next button not found');
			next.click();
			await new Promise(requestAnimationFrame);
			await new Promise(requestAnimationFrame);
			const slide = element.querySelector('#preview-slide');
			if (!slide) throw new Error('Carousel slide not found');
			return slide
				.getAnimations({ subtree: true })
				.filter((animation) => animation.playState === 'running').length;
		});
		await expect(carousel.getByRole('img', { name: /^Camping trip task list/ })).toBeVisible();
		if (reducedMotion === 'reduce') {
			expect(runningAnimations).toBe(0);
		} else {
			expect(runningAnimations).toBeGreaterThan(0);
		}
	});
}

test('FAQ answers expand and the page fits a narrow screen', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto('/');
	const carousel = page.getByRole('group', { name: 'App screenshots' });
	const image = carousel.getByRole('img', { name: /^Lists dashboard/ });
	const carouselWidth = await carousel.evaluate((element) => element.getBoundingClientRect().width);
	const imageWidth = await image.evaluate((element) => element.getBoundingClientRect().width);
	expect(carouselWidth - imageWidth).toBeLessThan(50);
	const item = page.locator('details').filter({ hasText: 'Why is LiteList a thing?' });
	await expect(item.getByText('I used building it to learning Svelte and Supabase.')).toBeHidden();
	await item.locator('summary').press('Enter');
	await expect(
		item.getByText(/I used building it to learning Svelte and Supabase\./)
	).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
