import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import {
	processProfilePicture,
	type ProfilePictureCrop
} from '../../src/lib/server/profile-picture';
import { test, expect } from './fixtures';

test.use({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 4 });

async function pattern(width: number, height: number, orientation = 1) {
	const pixels = Buffer.alloc(width * height * 3);
	const colors = [
		[235, 25, 30],
		[20, 200, 30],
		[30, 50, 230],
		[230, 210, 20],
		[220, 40, 200],
		[20, 200, 200]
	];
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const column = Math.floor(x / (Math.min(width, height) / 3)) % 3;
			const color = colors[Math.floor((y * 2) / height) * 3 + column];
			const offset = (y * width + x) * 3;
			pixels[offset] = color[0];
			pixels[offset + 1] = color[1];
			pixels[offset + 2] = color[2];
		}
	}
	return sharp(pixels, { raw: { width, height, channels: 3 } })
		.jpeg({ quality: 100, chromaSubsampling: '4:4:4' })
		.withMetadata({ orientation })
		.toBuffer();
}

async function previewCrop(page: Page): Promise<ProfilePictureCrop> {
	return page.getByTestId('cropper').evaluate((area) => {
		const image = area.parentElement?.querySelector('img');
		if (!image) throw new Error('Cropper image is missing.');
		const frame = area.getBoundingClientRect();
		const bounds = image.getBoundingClientRect();
		const x = Math.max(0, (frame.left - bounds.left) / bounds.width);
		const y = Math.max(0, (frame.top - bounds.top) / bounds.height);
		return {
			x,
			y,
			width: Math.min(1, (frame.right - bounds.left) / bounds.width) - x,
			height: Math.min(1, (frame.bottom - bounds.top) / bounds.height) - y
		};
	});
}

async function imageDifference(output: Buffer, preview: Buffer) {
	const pixels = (buffer: Buffer) =>
		sharp(buffer).resize(100, 100).removeAlpha().toColourspace('srgb').raw().toBuffer();
	const [actual, expected] = await Promise.all([pixels(output), pixels(preview)]);
	expect(actual.length).toBe(expected.length);
	let difference = 0;
	for (let i = 0; i < actual.length; i++) difference += Math.abs(actual[i] - expected[i]);
	return difference / actual.length;
}

async function comparePreview(page: Page, input: Buffer) {
	await expect(page.getByRole('button', { name: 'Save picture' })).toBeEnabled();
	const crop = await previewCrop(page);
	const output = await processProfilePicture(input, crop);
	const area = page.getByTestId('cropper');
	const bounds = await area.boundingBox();
	if (!bounds) throw new Error('Crop selection is not visible.');
	let preview: Buffer;
	if (bounds.width < 20) {
		const data = await area.evaluate((element) => {
			const image = element.parentElement?.querySelector('img');
			if (!image) throw new Error('Cropper image is missing.');
			const frame = element.getBoundingClientRect();
			const bounds = image.getBoundingClientRect();
			const canvas = document.createElement('canvas');
			canvas.width = 250;
			canvas.height = 250;
			const context = canvas.getContext('2d');
			if (!context) throw new Error('Canvas is unavailable.');
			context.fillStyle = '#0f172a';
			context.fillRect(0, 0, 250, 250);
			context.drawImage(
				image,
				((bounds.left - frame.left) / frame.width) * 250,
				((bounds.top - frame.top) / frame.height) * 250,
				(bounds.width / frame.width) * 250,
				(bounds.height / frame.height) * 250
			);
			return canvas.toDataURL('image/png').split(',')[1];
		});
		preview = Buffer.from(data, 'base64');
	} else {
		preview = await area.screenshot();
	}
	expect(
		await imageDifference(output, preview),
		`Preview differs from server output; crop=${JSON.stringify(crop)}`
	).toBeLessThan(8);
}

async function openPicker(page: Page, input: Buffer) {
	await page.goto('/account');
	await page.addStyleTag({
		content:
			'[data-testid="cropper"] { border: 0 !important; box-shadow: none !important; } [data-testid="cropper"]::before, [data-testid="cropper"]::after { display: none !important; }'
	});
	await expect(page.getByLabel('Choose picture')).toBeEnabled();
	await page.getByLabel('Choose picture').setInputFiles({
		name: 'picture.jpg',
		mimeType: 'image/jpeg',
		buffer: input
	});
	await expect(page.getByTestId('cropper')).toBeVisible();
}

for (const orientation of [1, 2, 3, 4, 5, 6, 7, 8]) {
	test(`account picker preview matches server crop for EXIF orientation ${orientation}`, async ({
		page,
		users
	}) => {
		const user = await users.create('picture-orientation');
		await users.signIn(page, user);
		const input = await pattern(840, 480, orientation);
		await openPicker(page, input);
		await comparePreview(page, input);

		const initial = await previewCrop(page);
		await page.getByLabel('Zoom').fill('2');
		await expect.poll(async () => (await previewCrop(page)).width).not.toBe(initial.width);
		const zoomed = JSON.stringify(await previewCrop(page));
		const image = page.getByTestId('container');
		const box = await image.boundingBox();
		if (!box) throw new Error('Cropper is not visible.');
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width, box.y + box.height, { steps: 4 });
		await page.mouse.up();
		await expect.poll(async () => JSON.stringify(await previewCrop(page))).not.toBe(zoomed);
		await comparePreview(page, input);
	});
}

test('account picker preview matches server crop for a panoramic image', async ({
	page,
	users
}) => {
	const user = await users.create('picture-panorama');
	await users.signIn(page, user);
	const input = await pattern(8192, 137);
	await openPicker(page, input);
	await page
		.getByTestId('container')
		.locator('..')
		.evaluate((element) => {
			element.style.width = '570px';
		});
	await expect
		.poll(async () => (await page.getByTestId('cropper').boundingBox())?.width)
		.toBeLessThan(9.6);
	await comparePreview(page, input);
	const initial = await previewCrop(page);
	await page.getByLabel('Zoom').fill('2');
	await expect.poll(async () => (await previewCrop(page)).width).not.toBe(initial.width);
	const zoomed = JSON.stringify(await previewCrop(page));
	const box = await page.getByTestId('container').boundingBox();
	if (!box) throw new Error('Cropper is not visible.');
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x - box.width * 3, box.y + box.height / 2, { steps: 4 });
	await page.mouse.up();
	await expect.poll(async () => JSON.stringify(await previewCrop(page))).not.toBe(zoomed);
	await expect(page.getByRole('button', { name: 'Save picture' })).toBeEnabled();
	await expect
		.poll(async () => {
			const crop = await previewCrop(page);
			return crop.x < 1 && crop.width > 0 && crop.x + crop.width > 0.999;
		})
		.toBe(true);
	await comparePreview(page, input);
	const visible = await previewCrop(page);
	const request = page.waitForRequest(
		(request) => request.method() === 'POST' && request.url().endsWith('/api/profile-picture')
	);
	await page.getByRole('button', { name: 'Save picture' }).click();
	const submitted: ProfilePictureCrop = (await request).postDataJSON().crop;
	for (const key of ['x', 'y', 'width', 'height'] as const) {
		expect(submitted[key]).toBeCloseTo(visible[key], 4);
	}
	await expect(
		page.getByRole('status').filter({ hasText: 'Profile picture saved.' })
	).toBeVisible();
});

test('account picker preview matches server crop for cat.jpg', async ({ page, users }) => {
	const path = resolve('tests/fixtures/profile-picture/cat.jpg');
	test.skip(!existsSync(path), 'Optional cat.jpg fixture is not present.');
	const user = await users.create('picture-cat');
	await users.signIn(page, user);
	const input = await readFile(path);
	await openPicker(page, input);
	await comparePreview(page, input);
});
