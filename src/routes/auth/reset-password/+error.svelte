<script lang="ts">
	import { resolve } from '$app/paths';
</script>

<svelte:head>
	<title>Reset password - LiteList</title>
</svelte:head>

<main class="grid min-h-screen place-items-center bg-slate-50 px-4 py-8">
	<div class="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
		<header class="mb-8">
			<p class="mb-2 text-sm font-bold tracking-wide text-teal-700 uppercase">LiteList</p>
			<h1 class="mb-2 text-3xl font-bold text-slate-900">Reset password</h1>
		</header>

		<p
			class="mb-6 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm leading-relaxed text-red-900"
			role="alert"
		>
			Could not verify the reset link. Request a new link and open it in the same browser and device
			where you requested it.
		</p>
		<a
			href={resolve('/auth/forgot-password')}
			class="inline-block text-sm font-semibold text-teal-700 hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-teal-500"
		>
			Request a new reset link
		</a>

		<div class="mt-6">
			<a
				href={resolve('/auth')}
				class="inline-block text-sm font-semibold text-teal-700 hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-teal-500"
			>
				Back to sign in
			</a>
		</div>
	</div>
</main>
