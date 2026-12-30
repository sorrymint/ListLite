import sharp, { type Metadata } from 'sharp';

export type ProfilePictureCrop = {
	x: number;
	y: number;
	width: number;
	height: number;
};

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 40_000_000;
const MAX_IMAGE_DIMENSION = 16_384;

export class ProfilePictureError extends Error {
	constructor(message: string, options?: ErrorOptions) {
		super(message, options);
		this.name = 'ProfilePictureError';
	}
}

function validateCrop(value: unknown): ProfilePictureCrop {
	if (typeof value !== 'object' || value === null) {
		throw new ProfilePictureError('Crop coordinates are required.');
	}
	const crop = value as Record<string, unknown>;
	const { x, y, width, height } = crop;
	if (
		typeof x !== 'number' ||
		typeof y !== 'number' ||
		typeof width !== 'number' ||
		typeof height !== 'number' ||
		![x, y, width, height].every(Number.isFinite) ||
		x < 0 ||
		y < 0 ||
		x >= 1 ||
		y >= 1 ||
		width <= 0 ||
		height <= 0 ||
		x + width > 1 + 1e-12 ||
		y + height > 1 + 1e-12
	) {
		throw new ProfilePictureError('Crop coordinates must be finite and within the image.');
	}
	return { x, y, width: Math.min(width, 1 - x), height: Math.min(height, 1 - y) };
}

export async function processProfilePicture(input: Buffer, coordinates: unknown): Promise<Buffer> {
	if (!Buffer.isBuffer(input) || input.length === 0 || input.length > MAX_FILE_BYTES) {
		throw new ProfilePictureError('The image must be between 1 byte and 25 MiB.');
	}
	const crop = validateCrop(coordinates);
	const image = sharp(input, { failOn: 'warning', limitInputPixels: MAX_IMAGE_PIXELS, pages: 1 });
	let metadata: Metadata;
	try {
		metadata = await image.metadata();
	} catch (cause) {
		throw new ProfilePictureError('The image is invalid or exceeds the pixel limit.', { cause });
	}
	if (!['jpeg', 'png', 'webp'].includes(metadata.format)) {
		throw new ProfilePictureError('Only JPEG, PNG, and WebP images are supported.');
	}

	const { width, height } = metadata.autoOrient;
	if (
		!width ||
		!height ||
		width > MAX_IMAGE_DIMENSION ||
		height > MAX_IMAGE_DIMENSION ||
		width * height > MAX_IMAGE_PIXELS
	) {
		throw new ProfilePictureError('The image dimensions exceed the supported limits.');
	}

	const selectionWidth = crop.width * width;
	const selectionHeight = crop.height * height;
	// Browser layout rounding can make the two dimensions differ slightly.
	if (
		Math.abs(selectionWidth - selectionHeight) >
		Math.max(2, 0.02 * Math.max(selectionWidth, selectionHeight))
	) {
		throw new ProfilePictureError('The selected crop must be square.');
	}

	const size = Math.max(
		1,
		Math.min(width, height, Math.round(Math.min(selectionWidth, selectionHeight)))
	);
	const left = Math.max(
		0,
		Math.min(width - size, Math.round(crop.x * width + (selectionWidth - size) / 2))
	);
	const top = Math.max(
		0,
		Math.min(height - size, Math.round(crop.y * height + (selectionHeight - size) / 2))
	);

	return image
		.autoOrient()
		.extract({ left, top, width: size, height: size })
		.resize(250, 250)
		.webp()
		.toBuffer();
}
