import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, type Browser } from 'playwright';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { processProfilePicture, ProfilePictureError } from './profile-picture';

const square = { x: 0, y: 0, width: 1, height: 1 };
const catPath = resolve('tests/fixtures/profile-picture/cat.jpg');

function quadrantPixels(width: number, height: number) {
	const pixels = Buffer.alloc(width * height * 3);
	const colors = [
		[255, 0, 0],
		[0, 255, 0],
		[0, 0, 255],
		[255, 255, 0]
	];
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const color = colors[(y >= height / 2 ? 2 : 0) + (x >= width / 2 ? 1 : 0)];
			const offset = (y * width + x) * 3;
			pixels[offset] = color[0];
			pixels[offset + 1] = color[1];
			pixels[offset + 2] = color[2];
		}
	}
	return pixels;
}

async function pixel(image: Buffer, x = 125, y = 125) {
	const { data, info } = await sharp(image)
		.ensureAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });
	return [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)];
}

describe('processProfilePicture', () => {
	it('extracts the selected square and returns a metadata-free 250px WebP', async () => {
		const input = await sharp(quadrantPixels(40, 20), {
			raw: { width: 40, height: 20, channels: 3 }
		})
			.png()
			.withMetadata({ orientation: 1 })
			.toBuffer();
		const output = await processProfilePicture(input, { x: 0.5, y: 0, width: 0.5, height: 1 });
		const metadata = await sharp(output).metadata();
		expect(metadata).toMatchObject({ format: 'webp', width: 250, height: 250 });
		expect(metadata.exif).toBeUndefined();
		expect(metadata.icc).toBeUndefined();
		expect((await pixel(output, 125, 40))[1]).toBeGreaterThan(240);
		expect((await pixel(output, 125, 210))[0]).toBeGreaterThan(240);
	});

	it('keeps transparency and upscales a small image', async () => {
		const input = await sharp({
			create: { width: 2, height: 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
		})
			.png()
			.toBuffer();
		const output = await processProfilePicture(input, square);
		expect(await sharp(output).metadata()).toMatchObject({
			width: 250,
			height: 250,
			hasAlpha: true
		});
		expect((await pixel(output))[3]).toBe(0);
	});

	it('rounds a fractional crop safely at the image boundary', async () => {
		const input = await sharp(quadrantPixels(80, 40), {
			raw: { width: 80, height: 40, channels: 3 }
		})
			.png()
			.toBuffer();
		const output = await processProfilePicture(input, {
			x: 0.75001,
			y: 0.5,
			width: 0.24999,
			height: 0.5
		});
		const color = await pixel(output);
		expect(color[0]).toBeGreaterThan(240);
		expect(color[1]).toBeGreaterThan(240);
		expect(color[2]).toBeLessThan(15);
	});

	it('accepts floating-point noise at the image boundary', async () => {
		const input = await sharp({
			create: { width: 20, height: 20, channels: 3, background: 'red' }
		})
			.png()
			.toBuffer();
		const output = await processProfilePicture(input, {
			x: 0.1,
			y: 0.1,
			width: 0.9000000000000001,
			height: 0.9000000000000001
		});
		expect(await sharp(output).metadata()).toMatchObject({ width: 250, height: 250 });
	});

	it('uses the first frame of an animated WebP', async () => {
		const raw = Buffer.alloc(20 * 40 * 3);
		for (let y = 0; y < 40; y++) {
			for (let x = 0; x < 20; x++) {
				raw[(y * 20 + x) * 3 + (y < 20 ? 0 : 2)] = 255;
			}
		}
		const input = await sharp(raw, { raw: { width: 20, height: 40, channels: 3, pageHeight: 20 } })
			.webp({ loop: 0, delay: [100, 100] })
			.toBuffer();
		expect((await sharp(input).metadata()).pages).toBe(2);
		const output = await processProfilePicture(input, square);
		const color = await pixel(output);
		expect(color[0]).toBeGreaterThan(240);
		expect(color[2]).toBeLessThan(15);
	});

	it.each([
		null,
		{},
		{ ...square, x: -0.1 },
		{ ...square, x: 1 },
		{ ...square, width: 0 },
		{ ...square, x: 0.1 },
		{ ...square, width: NaN },
		{ ...square, height: Infinity },
		{ ...square, width: '1' },
		{ x: 0, y: 0, width: 0.5, height: 1 }
	])('rejects invalid or non-square crop coordinates: %o', async (crop) => {
		const input = await sharp({ create: { width: 40, height: 40, channels: 3, background: 'red' } })
			.png()
			.toBuffer();
		await expect(processProfilePicture(input, crop)).rejects.toBeInstanceOf(ProfilePictureError);
	});

	it('rejects empty, oversized, malformed, unsupported and excessive-dimension inputs', async () => {
		await expect(processProfilePicture(Buffer.alloc(0), square)).rejects.toThrow('25 MiB');
		await expect(processProfilePicture(Buffer.alloc(25 * 1024 * 1024 + 1), square)).rejects.toThrow(
			'25 MiB'
		);
		await expect(processProfilePicture(Buffer.from('not an image'), square)).rejects.toThrow(
			'invalid'
		);
		const gif = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'red' } })
			.gif()
			.toBuffer();
		await expect(processProfilePicture(gif, square)).rejects.toThrow('Only JPEG');
		const wide = await sharp({
			create: { width: 16_385, height: 1, channels: 3, background: 'red' }
		})
			.png()
			.toBuffer();
		await expect(processProfilePicture(wide, square)).rejects.toThrow('dimensions');
	});

	it('rejects images exceeding the decoded-pixel limit', async () => {
		const input = await sharp({
			create: { width: 8_000, height: 5_001, channels: 3, background: 'red' }
		})
			.png()
			.toBuffer();
		await expect(processProfilePicture(input, square)).rejects.toThrow('pixel limit');
	});

	it.skipIf(!existsSync(catPath))('processes the optional cat.jpg fixture', async () => {
		const input = await readFile(catPath);
		const metadata = await sharp(input).metadata();
		expect(metadata.format).toBe('jpeg');
		const { width, height } = metadata.autoOrient;
		const side = Math.min(width, height);
		const crop = {
			x: (width - side) / 2 / width,
			y: (height - side) / 2 / height,
			width: side / width,
			height: side / height
		};
		const output = await processProfilePicture(input, crop);
		expect(await sharp(output).metadata()).toMatchObject({
			format: 'webp',
			width: 250,
			height: 250
		});
	});
});

describe('browser orientation matches server cropping', () => {
	let browser: Browser;
	beforeAll(async () => {
		browser = await chromium.launch();
	});
	afterAll(async () => {
		await browser.close();
	});

	it.each([1, 2, 3, 4, 5, 6, 7, 8])(
		'matches browser pixels for EXIF orientation %i',
		async (orientation) => {
			const input = await sharp(quadrantPixels(40, 20), {
				raw: { width: 40, height: 20, channels: 3 }
			})
				.jpeg({ quality: 100, chromaSubsampling: '4:4:4' })
				.withMetadata({ orientation })
				.toBuffer();
			const page = await browser.newPage();
			try {
				const browserImage = await page.evaluate(async (base64) => {
					const image = new Image();
					image.src = `data:image/jpeg;base64,${base64}`;
					await image.decode();
					const canvas = document.createElement('canvas');
					canvas.width = image.naturalWidth;
					canvas.height = image.naturalHeight;
					const context = canvas.getContext('2d')!;
					context.drawImage(image, 0, 0);
					return {
						width: image.naturalWidth,
						height: image.naturalHeight,
						pixels: [
							[...context.getImageData(5, 5, 1, 1).data],
							[...context.getImageData(image.naturalWidth - 5, image.naturalHeight - 5, 1, 1).data]
						]
					};
				}, input.toString('base64'));
				expect(browserImage.width).toBe(orientation >= 5 ? 20 : 40);
				expect(browserImage.height).toBe(orientation >= 5 ? 40 : 20);
				const expectedTopLeft = [
					[255, 0, 0],
					[0, 255, 0],
					[255, 255, 0],
					[0, 0, 255],
					[255, 0, 0],
					[0, 0, 255],
					[255, 255, 0],
					[0, 255, 0]
				][orientation - 1];
				for (let channel = 0; channel < 3; channel++) {
					expect(Math.abs(browserImage.pixels[0][channel] - expectedTopLeft[channel])).toBeLessThan(
						15
					);
				}
				for (const corner of [0, 1]) {
					const output = await processProfilePicture(input, {
						x: corner * (1 - 10 / browserImage.width),
						y: corner * (1 - 10 / browserImage.height),
						width: 10 / browserImage.width,
						height: 10 / browserImage.height
					});
					const actual = await pixel(output);
					for (let channel = 0; channel < 4; channel++) {
						expect(Math.abs(actual[channel] - browserImage.pixels[corner][channel])).toBeLessThan(
							15
						);
					}
				}
			} finally {
				await page.close();
			}
		}
	);
});
