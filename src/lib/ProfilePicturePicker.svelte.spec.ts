import { page } from 'vitest/browser';
import { expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../routes/layout.css';
import ProfilePicturePicker, { type ProfilePictureSelection } from './ProfilePicturePicker.svelte';

it('retains the original image and normalized crop as the selection changes', async () => {
	const onselectionchange = vi.fn<(selection: ProfilePictureSelection | null) => void>();
	render(ProfilePicturePicker, { onselectionchange });

	const canvas = document.createElement('canvas');
	canvas.width = 400;
	canvas.height = 200;
	const blob = await new Promise<Blob>((resolve, reject) =>
		canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('PNG creation failed'))))
	);
	await page
		.getByLabelText('Choose picture')
		.upload(new File([blob], 'picture.png', { type: 'image/png' }));

	const latest = () => onselectionchange.mock.lastCall?.[0];
	await expect.poll(() => latest()?.crop.width).toBeCloseTo(0.5);
	expect(latest()?.file.name).toBe('picture.png');
	expect(latest()?.file.size).toBe(blob.size);
	expect(latest()?.crop.x).toBeCloseTo(0.25);
	expect(latest()?.crop.y).toBeCloseTo(0);
	expect(latest()?.crop.height).toBeCloseTo(1);

	await page.getByRole('button', { name: 'Move left' }).click();
	await expect.poll(() => latest()?.crop.x).toBeGreaterThan(0.25);
	await page.getByLabelText('Zoom').fill('2');
	await expect.poll(() => latest()?.crop.width).toBeCloseTo(0.25);
	expect(latest()?.crop.height).toBeCloseTo(0.5);

	const beforeDrag = latest()!.crop.x;
	const cropper = document.querySelector('[data-testid="container"]')!;
	cropper.dispatchEvent(new MouseEvent('mousedown', { clientX: 100, clientY: 100, bubbles: true }));
	document.dispatchEvent(
		new MouseEvent('mousemove', { clientX: 120, clientY: 100, bubbles: true })
	);
	await new Promise(requestAnimationFrame);
	document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
	await expect.poll(() => latest()?.crop.x).toBeLessThan(beforeDrag);

	canvas.width = 200;
	canvas.height = 400;
	const portrait = await new Promise<Blob>((resolve, reject) =>
		canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('PNG creation failed'))))
	);
	await page
		.getByLabelText('Choose picture')
		.upload(new File([portrait], 'portrait.png', { type: 'image/png' }));
	await expect.poll(() => latest()?.file.name).toBe('portrait.png');
	await expect.poll(() => latest()?.crop.width).toBeCloseTo(1);
	expect(latest()?.crop.height).toBeCloseTo(0.5);
	expect(latest()?.crop.y).toBeCloseTo(0.25);

	await page.getByRole('button', { name: 'Cancel' }).click();
	expect(latest()).toBeNull();
});

async function jpegWithOrientation(width: number, height: number, orientation: number) {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext('2d');
	if (!context) throw new Error('Canvas is unavailable.');
	context.fillStyle = 'red';
	context.fillRect(0, 0, width, height);
	const jpeg = await new Promise<Blob>((resolve, reject) =>
		canvas.toBlob(
			(result) => (result ? resolve(result) : reject(new Error('JPEG creation failed'))),
			'image/jpeg'
		)
	);
	const exif = new Uint8Array([
		0xff,
		0xe1,
		0x00,
		0x22,
		0x45,
		0x78,
		0x69,
		0x66,
		0x00,
		0x00,
		0x49,
		0x49,
		0x2a,
		0x00,
		0x08,
		0x00,
		0x00,
		0x00,
		0x01,
		0x00,
		0x12,
		0x01,
		0x03,
		0x00,
		0x01,
		0x00,
		0x00,
		0x00,
		orientation,
		0x00,
		0x00,
		0x00,
		0x00,
		0x00,
		0x00,
		0x00
	]);
	return new File([jpeg.slice(0, 2), exif, jpeg.slice(2)], 'oriented.jpg', { type: 'image/jpeg' });
}

it.each([
	...Array.from({ length: 8 }, (_, index) => ({
		orientation: index + 1,
		width: 840,
		height: 480,
		containerWidth: 590
	})),
	{ orientation: 1, width: 8192, height: 137, containerWidth: 590 },
	{ orientation: 1, width: 8192, height: 137, containerWidth: 570 },
	{ orientation: 1, width: 137, height: 8192, containerWidth: 570 }
])(
	'reports the visible selection for orientation $orientation and $width × $height',
	async ({ orientation, width, height, containerWidth }) => {
		const onselectionchange = vi.fn<(selection: ProfilePictureSelection | null) => void>();
		const { container } = render(ProfilePicturePicker, { onselectionchange });
		container.style.width = `${containerWidth}px`;
		await page
			.getByLabelText('Choose picture')
			.upload(await jpegWithOrientation(width, height, orientation));
		const latest = () => onselectionchange.mock.lastCall?.[0];
		await expect.poll(() => latest()?.crop).toBeDefined();

		function checkSelection() {
			const image = container.querySelector('img');
			const area = container.querySelector('[data-testid="cropper"]');
			if (!image || !area || !latest()) throw new Error('Cropper selection is not ready.');
			const bounds = image.getBoundingClientRect();
			const frame = area.getBoundingClientRect();
			const x = Math.max(0, (frame.left - bounds.left) / bounds.width);
			const y = Math.max(0, (frame.top - bounds.top) / bounds.height);
			const crop = latest()!.crop;
			expect(crop.x).toBeCloseTo(x, 3);
			expect(crop.y).toBeCloseTo(y, 3);
			expect(crop.width).toBeCloseTo(
				Math.min(1, (frame.right - bounds.left) / bounds.width) - x,
				3
			);
			expect(crop.height).toBeCloseTo(
				Math.min(1, (frame.bottom - bounds.top) / bounds.height) - y,
				3
			);
			const selectedWidth = crop.width * image.naturalWidth;
			const selectedHeight = crop.height * image.naturalHeight;
			expect(Math.abs(selectedWidth - selectedHeight)).toBeLessThanOrEqual(
				Math.max(2, 0.02 * Math.max(selectedWidth, selectedHeight))
			);
		}

		checkSelection();
		const previous = latest()!.crop.width;
		await page.getByLabelText('Zoom').fill('2');
		await expect.poll(() => latest()?.crop.width).not.toBe(previous);
		await page.getByRole('button', { name: 'Move left' }).click();
		await expect.poll(() => latest()?.crop).toBeDefined();
		checkSelection();

		if (width === 8192 && containerWidth === 570) {
			const frame = container.querySelector('[data-testid="cropper"]')!;
			const previousSize = frame.getBoundingClientRect().width;
			container.style.width = '460px';
			await expect.poll(() => frame.getBoundingClientRect().width).not.toBe(previousSize);
			await expect.poll(() => latest()?.crop).toBeDefined();
			checkSelection();
		}
	}
);
