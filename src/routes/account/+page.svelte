<script lang="ts">
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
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
							<button
								type="button"
								disabled
								class="cursor-not-allowed rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-500 opacity-60"
							>
								Upload picture (Coming soon)
							</button>
						</div>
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
