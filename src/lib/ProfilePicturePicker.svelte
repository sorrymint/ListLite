<script module lang="ts">
	export type ProfilePictureSelection = {
		file: File;
		crop: { x: number; y: number; width: number; height: number };
	};
</script>

<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import Cropper from 'svelte-easy-crop';

	let {
		onselectionchange,
		onsave,
		saving = false,
		progress = 0,
		processing = false,
		avatarUrl = null
	}: {
		onselectionchange: (selection: ProfilePictureSelection | null) => void;
		onsave?: () => Promise<boolean>;
		saving?: boolean;
		progress?: number;
		processing?: boolean;
		avatarUrl?: string | null;
	} = $props();

	// A file chosen before hydration would be silently ignored.
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});

	let imageUrl = $state('');
	let error = $state('');
	let crop = $state({ x: 0, y: 0 });
	let zoom = $state(1);
	let cropSize = $state<{ width: number; height: number } | null>(null);
	let hasCrop = $state(false);
	let failedAvatarUrl = $state<string | null>(null);
	let cropContainer: HTMLDivElement | undefined;
	let selectedFile: File | null = null;
	let selectionVersion = 0;
	let pendingCapture: number | undefined;

	function clearImage() {
		selectionVersion += 1;
		if (pendingCapture !== undefined) cancelAnimationFrame(pendingCapture);
		pendingCapture = undefined;
		selectedFile = null;
		hasCrop = false;
		onselectionchange(null);
		if (imageUrl) URL.revokeObjectURL(imageUrl);
		imageUrl = '';
		crop = { x: 0, y: 0 };
		zoom = 1;
		cropSize = null;
	}

	function cancelSelection() {
		clearImage();
		error = '';
	}

	async function saveSelection() {
		if (onsave && (await onsave())) cancelSelection();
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

	function captureCrop() {
		if (pendingCapture !== undefined) cancelAnimationFrame(pendingCapture);
		hasCrop = false;
		onselectionchange(null);
		pendingCapture = requestAnimationFrame(() => {
			pendingCapture = undefined;
			const image = cropContainer?.querySelector('img');
			const area = cropContainer?.querySelector('[data-testid="cropper"]');
			if (!selectedFile || !image || !area) return;
			const bounds = image.getBoundingClientRect();
			const frame = area.getBoundingClientRect();
			// The cropper rounds image dimensions; use the actual rendered size instead.
			const size = Math.min(bounds.width, bounds.height) / zoom;
			if (Math.abs(frame.width - size) > 0.02 || Math.abs(frame.height - size) > 0.02) {
				cropSize = { width: size, height: size };
				captureCrop();
				return;
			}
			const dx =
				bounds.width >= frame.width
					? Math.min(0, frame.left - bounds.left) + Math.max(0, frame.right - bounds.right)
					: 0;
			const dy =
				bounds.height >= frame.height
					? Math.min(0, frame.top - bounds.top) + Math.max(0, frame.bottom - bounds.bottom)
					: 0;
			if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
				crop = { x: crop.x + dx, y: crop.y + dy };
				captureCrop();
				return;
			}
			const x = Math.max(0, (frame.left - bounds.left) / bounds.width);
			const y = Math.max(0, (frame.top - bounds.top) / bounds.height);
			const width = Math.min(1, (frame.right - bounds.left) / bounds.width) - x;
			const height = Math.min(1, (frame.bottom - bounds.top) / bounds.height) - y;
			if (
				![x, y, width, height].every(Number.isFinite) ||
				x >= 1 ||
				y >= 1 ||
				width <= 0 ||
				height <= 0
			) {
				hasCrop = false;
				onselectionchange(null);
				error = 'The image selection could not be calculated. Choose the image again.';
				return;
			}
			error = '';
			hasCrop = true;
			onselectionchange({ file: selectedFile, crop: { x, y, width, height } });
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
	<div class="flex size-16 items-center justify-center rounded-full bg-slate-100 text-slate-400">
		{#if avatarUrl && avatarUrl !== failedAvatarUrl}
			<img
				src={avatarUrl}
				alt="Your avatar"
				class="size-16 rounded-full object-cover"
				onerror={() => (failedAvatarUrl = avatarUrl)}
			/>
		{:else}
			<svg class="size-8" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
				<circle cx="12" cy="8" r="4" />
				<path d="M20 21a8 8 0 0 0-16 0" />
			</svg>
		{/if}
	</div>
	<label
		class="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 focus-within:ring-2 focus-within:ring-blue-600 hover:bg-slate-50"
	>
		Choose picture
		<input
			type="file"
			accept="image/jpeg,image/png,image/webp"
			class="sr-only"
			disabled={!ready || saving}
			onchange={selectImage}
		/>
	</label>
</div>
<p class="mt-2 text-sm text-slate-600">JPEG, PNG, or WebP, up to 25 MiB.</p>
{#if avatarUrl && avatarUrl === failedAvatarUrl}
	<p role="alert" class="mt-2 text-sm text-red-700">
		Could not load your profile picture. Refresh the page to try again.
	</p>
{/if}
{#if error}
	<p role="alert" class="mt-2 text-sm text-red-700">{error}</p>
{/if}
{#if imageUrl}
	<div class="mt-4 space-y-4">
		<p class="text-sm text-slate-600">Your picture will be uploaded only when you save it.</p>
		<div
			{@attach (element) => {
				cropContainer = element;
				const observer = new ResizeObserver(captureCrop);
				observer.observe(element);
				return () => {
					observer.disconnect();
					cropContainer = undefined;
				};
			}}
			class="relative h-72 overflow-hidden rounded-lg bg-slate-900"
		>
			<Cropper
				image={imageUrl}
				bind:crop
				bind:zoom
				aspect={1}
				{cropSize}
				oncropcomplete={captureCrop}
			/>
		</div>
		<p class="text-sm text-slate-600">Drag the image or use the controls to position it.</p>
		<div class="flex flex-wrap gap-2" aria-label="Move image">
			<button
				type="button"
				disabled={saving}
				class="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"
				onclick={() => clampPosition(crop.x, crop.y - 10)}>Move up</button
			>
			<button
				type="button"
				disabled={saving}
				class="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"
				onclick={() => clampPosition(crop.x - 10, crop.y)}>Move left</button
			>
			<button
				type="button"
				disabled={saving}
				class="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"
				onclick={() => clampPosition(crop.x + 10, crop.y)}>Move right</button
			>
			<button
				type="button"
				disabled={saving}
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
				disabled={saving}
				value={zoom}
				oninput={changeZoom}
				class="mt-2 block w-full"
			/>
		</label>
		<div class="flex flex-wrap gap-2">
			<button
				type="button"
				disabled={!onsave || !hasCrop || saving}
				onclick={saveSelection}
				class="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
			>
				Save picture
			</button>
			<button
				type="button"
				disabled={saving}
				class="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
				onclick={cancelSelection}>Cancel</button
			>
		</div>
		{#if saving}
			{#if processing}
				<p role="status" class="text-sm text-slate-700">Processing picture...</p>
			{:else}
				<label class="block text-sm text-slate-700">
					Uploading picture: {progress}%
					<progress class="mt-2 block w-full" max="100" value={progress}></progress>
				</label>
			{/if}
		{/if}
	</div>
{/if}
