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
