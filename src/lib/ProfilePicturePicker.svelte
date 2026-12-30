<script module lang="ts">
	export type ProfilePictureSelection = {
		file: File;
		crop: { x: number; y: number; width: number; height: number };
	};
</script>

<script lang="ts">
	import { onDestroy } from 'svelte';
	import Cropper, { type OnCropCompleteEvent } from 'svelte-easy-crop';

	let {
		onselectionchange
	}: { onselectionchange: (selection: ProfilePictureSelection | null) => void } = $props();

	let imageUrl = $state('');
	let error = $state('');
	let crop = $state({ x: 0, y: 0 });
	let zoom = $state(1);
	let cropContainer: HTMLDivElement | undefined;
	let selectedFile: File | null = null;
	let selectionVersion = 0;

	function clearImage() {
		selectionVersion += 1;
		selectedFile = null;
		onselectionchange(null);
		if (imageUrl) URL.revokeObjectURL(imageUrl);
		imageUrl = '';
		crop = { x: 0, y: 0 };
		zoom = 1;
	}

	function cancelSelection() {
		clearImage();
		error = '';
	}

	function selectImage(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;

		clearImage();
		error = '';
		if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
			error = 'Choose a JPEG, PNG, or WebP image.';
			return;
		}
		if (file.size > 25 * 1024 * 1024) {
			error = 'Choose an image no larger than 25 MiB.';
			return;
		}

		const url = URL.createObjectURL(file);
		const currentSelection = selectionVersion;
		const image = new Image();
		image.onload = () => {
			if (currentSelection !== selectionVersion) {
				URL.revokeObjectURL(url);
				return;
			}
			selectedFile = file;
			imageUrl = url;
		};
		image.onerror = () => {
			URL.revokeObjectURL(url);
			if (currentSelection === selectionVersion)
				error = 'This image could not be opened. Choose another image.';
		};
		image.src = url;
	}

	function captureCrop({ percent }: OnCropCompleteEvent) {
		if (!selectedFile) return;
		const { x, y, width, height } = percent;
		if (
			![x, y, width, height].every(Number.isFinite) ||
			x < 0 ||
			y < 0 ||
			x >= 100 ||
			y >= 100 ||
			width <= 0 ||
			height <= 0 ||
			x + width > 100.000001 ||
			y + height > 100.000001
		) {
			onselectionchange(null);
			error = 'The image selection could not be calculated. Choose the image again.';
			return;
		}
		error = '';
		onselectionchange({
			file: selectedFile,
			crop: {
				x: x / 100,
				y: y / 100,
				width: Math.min(width, 100 - x) / 100,
				height: Math.min(height, 100 - y) / 100
			}
		});
	}

	function clampPosition(x: number, y: number, nextZoom = zoom) {
		const image = cropContainer?.querySelector('img');
		const area = cropContainer?.querySelector('[data-testid="cropper"]');
		if (!image || !(area instanceof HTMLElement)) return;
		const maxX = Math.max(0, (image.clientWidth * nextZoom - area.clientWidth) / 2);
		const maxY = Math.max(0, (image.clientHeight * nextZoom - area.clientHeight) / 2);
		crop = {
			x: Math.max(-maxX, Math.min(maxX, x)),
			y: Math.max(-maxY, Math.min(maxY, y))
		};
	}

	function changeZoom(event: Event) {
		zoom = Number((event.currentTarget as HTMLInputElement).value);
		clampPosition(crop.x, crop.y, zoom);
	}

	onDestroy(clearImage);
</script>

<p class="block text-sm font-semibold text-slate-900">Profile picture</p>
<div class="mt-2 flex items-center gap-4">
	<div
		class="flex size-16 items-center justify-center rounded-full bg-slate-100 text-slate-400"
		aria-hidden="true"
	>
		<svg class="size-8" viewBox="0 0 24 24" fill="currentColor">
			<circle cx="12" cy="8" r="4" />
			<path d="M20 21a8 8 0 0 0-16 0" />
		</svg>
	</div>
	<label
		class="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 focus-within:ring-2 focus-within:ring-blue-600 hover:bg-slate-50"
	>
		Choose picture
		<input
			type="file"
			accept="image/jpeg,image/png,image/webp"
			class="sr-only"
			onchange={selectImage}
		/>
	</label>
</div>
<p class="mt-2 text-sm text-slate-600">JPEG, PNG, or WebP, up to 25 MiB.</p>
{#if error}
	<p role="alert" class="mt-2 text-sm text-red-700">{error}</p>
{/if}
{#if imageUrl}
	<div class="mt-4 space-y-4">
		<p class="text-sm text-slate-600">
			Preview only. Your picture will not be uploaded or saved yet.
		</p>
		<div
			{@attach (element) => {
				cropContainer = element;
				return () => {
					cropContainer = undefined;
				};
			}}
			class="relative h-72 overflow-hidden rounded-lg bg-slate-900"
		>
			<Cropper image={imageUrl} bind:crop bind:zoom aspect={1} oncropcomplete={captureCrop} />
		</div>
		<p class="text-sm text-slate-600">Drag the image or use the controls to position it.</p>
		<div class="flex flex-wrap gap-2" aria-label="Move image">
			<button
				type="button"
				class="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"
				onclick={() => clampPosition(crop.x, crop.y - 10)}>Move up</button
			>
			<button
				type="button"
				class="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"
				onclick={() => clampPosition(crop.x - 10, crop.y)}>Move left</button
			>
			<button
				type="button"
				class="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"
				onclick={() => clampPosition(crop.x + 10, crop.y)}>Move right</button
			>
			<button
				type="button"
				class="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"
				onclick={() => clampPosition(crop.x, crop.y + 10)}>Move down</button
			>
		</div>
		<label class="block text-sm font-semibold text-slate-900">
			Zoom
			<input
				type="range"
				min="1"
				max="3"
				step="0.05"
				value={zoom}
				oninput={changeZoom}
				class="mt-2 block w-full"
			/>
		</label>
		<div class="flex flex-wrap gap-2">
			<button
				type="button"
				disabled
				class="cursor-not-allowed rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white opacity-60"
			>
				Save picture (coming soon)
			</button>
			<button
				type="button"
				class="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
				onclick={cancelSelection}>Cancel</button
			>
		</div>
	</div>
{/if}
