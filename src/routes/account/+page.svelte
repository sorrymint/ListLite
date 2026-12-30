<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { createBrowserClient } from '@supabase/ssr';
	import { onMount } from 'svelte';
	import { Upload } from 'tus-js-client';
	import ProfilePicturePicker, {
		type ProfilePictureSelection
	} from '#lib/ProfilePicturePicker.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let pictureSelection = $state<ProfilePictureSelection | null>(null);
	let saving = $state(false);
	let processing = $state(false);
	let progress = $state(0);
	let saveError = $state('');
	let saveMessage = $state('');

	onMount(() => {
		const timer = setInterval(() => {
			if (!data.avatarUrl) return;
			invalidateAll().catch((cause) => {
				console.error('Unable to refresh profile picture:', cause);
				saveError = 'Could not refresh your profile picture. Refresh the page to try again.';
			});
		}, 240_000);
		return () => clearInterval(timer);
	});

	async function savePicture(): Promise<boolean> {
		const selection = pictureSelection;
		const config = data.profilePictureConfig;
		if (!selection || !config || saving) return false;
		saving = true;
		processing = false;
		progress = 0;
		saveError = '';
		saveMessage = '';
		const client = createBrowserClient(config.url, config.publishableKey);
		const uploadId = crypto.randomUUID();
		const path = `${data.user.id}/${uploadId}`;
		let upload: Upload | undefined;
		let uploaded = false;

		try {
			const { data: sessionData, error: sessionError } = await client.auth.getSession();
			if (sessionError || !sessionData.session) {
				throw new Error('Your session has expired. Sign in and try again.');
			}
			upload = new Upload(selection.file, {
				endpoint: new URL('/storage/v1/upload/resumable', config.url).toString(),
				headers: {
					authorization: `Bearer ${sessionData.session.access_token}`,
					apikey: config.publishableKey
				},
				metadata: {
					bucketName: 'profile-picture-staging',
					objectName: path,
					contentType: selection.file.type,
					cacheControl: '3600'
				},
				chunkSize: 6 * 1024 * 1024,
				retryDelays: [0, 1000, 3000, 5000],
				uploadDataDuringCreation: true,
				removeFingerprintOnSuccess: true,
				onProgress: (sent, total) => (progress = Math.round((sent / total) * 100))
			});
			const currentUpload = upload;
			await new Promise<void>((resolve, reject) => {
				currentUpload.options.onSuccess = () => resolve();
				currentUpload.options.onError = reject;
				currentUpload.start();
			});
			uploaded = true;
			processing = true;
			const response = await fetch('/api/profile-picture', {
				method: 'POST',
				headers: { 'content-type': 'application/json', accept: 'application/json' },
				body: JSON.stringify({ uploadId, crop: selection.crop })
			});
			const result: { saved?: boolean; message?: string; warning?: string | null } =
				await response.json();
			if (!response.ok || result.saved !== true) {
				throw new Error(result.message || 'Could not confirm your picture was saved.');
			}
			saveMessage = result.warning || 'Profile picture saved.';
			try {
				await invalidateAll();
			} catch (refreshError) {
				console.error('Unable to refresh saved profile picture:', refreshError);
				saveError = 'Your picture was saved, but the page could not refresh. Reload to see it.';
			}
			return true;
		} catch (cause) {
			console.error('Profile picture save failed:', cause);
			let cleanupFailed = false;
			if (upload && !uploaded && upload.url) {
				try {
					await upload.abort(true);
				} catch (abortError) {
					console.error('Unable to terminate profile picture upload:', abortError);
					cleanupFailed = true;
				}
			}
			if (upload) {
				const { error: cleanupError } = await client.storage
					.from('profile-picture-staging')
					.remove([path]);
				if (cleanupError) {
					console.error('Unable to remove staged profile picture:', cleanupError);
					cleanupFailed = true;
				}
			}
			saveError =
				(cause instanceof Error ? cause.message : 'Could not save your picture.') +
				(cleanupFailed ? ' Temporary upload cleanup failed.' : '');
			return false;
		} finally {
			saving = false;
			processing = false;
		}
	}
</script>

<svelte:head>
	<title>Account Settings - LiteList</title>
</svelte:head>

<div class="min-h-screen bg-slate-50">
	<header class="sticky top-0 z-40 border-b border-slate-200 bg-white">
		<div class="mx-auto flex max-w-2xl items-center justify-between px-4 py-4 sm:py-6">
			<div>
				<h1 class="text-2xl font-bold text-slate-900 sm:text-3xl">Account Settings</h1>
			</div>
			<a
				href="/lists"
				class="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100"
			>
				Back to Lists
			</a>
		</div>
	</header>

	<main class="mx-auto max-w-2xl px-4 py-6 sm:py-8">
		<section class="rounded-lg border border-slate-200 bg-white p-6">
			<div>
				<h2 class="mb-4 text-lg font-bold text-slate-900">Account Information</h2>
				<div class="space-y-4">
					<div>
						<p class="block text-sm font-semibold text-slate-900">Email</p>
						<p class="mt-1 text-slate-600">{data.user?.email || 'Not available'}</p>
					</div>
					<div>
						<ProfilePicturePicker
							onselectionchange={(selection) => (pictureSelection = selection)}
							onsave={data.profilePictureConfig ? savePicture : undefined}
							avatarUrl={data.avatarUrl}
							{saving}
							{processing}
							{progress}
						/>
						{#if data.avatarError || saveError}
							<p role="alert" class="mt-2 text-sm text-red-700">{saveError || data.avatarError}</p>
						{/if}
						{#if saveMessage}
							<p role="status" class="mt-2 text-sm text-slate-700">{saveMessage}</p>
						{/if}
					</div>
				</div>
			</div>

			<div class="mt-6 border-t border-slate-200 pt-6">
				<h2 class="mb-4 text-lg font-bold text-slate-900">Danger Zone</h2>
				<p class="mb-4 text-sm text-slate-600">
					Deleting your account permanently deletes lists you own, including those shared with
					others. This cannot be undone.
				</p>
				<form action="/auth?/deleteAccount" method="POST">
					<label class="mb-4 flex items-start gap-2 text-sm text-slate-700">
						<input type="checkbox" required class="mt-1" />
						I understand that deleting my account is permanent.
					</label>
					<button
						type="submit"
						class="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white transition-colors hover:bg-red-700"
					>
						Delete Account
					</button>
				</form>
			</div>
		</section>
	</main>
</div>
