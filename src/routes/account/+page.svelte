<script lang="ts">
	import ProfilePicturePicker, {
		type ProfilePictureSelection
	} from '#lib/ProfilePicturePicker.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let pictureSelection = $state<ProfilePictureSelection | null>(null);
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
						/>
						{#if pictureSelection}
							<p class="mt-2 text-sm text-slate-600">Picture selection ready for future upload.</p>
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
