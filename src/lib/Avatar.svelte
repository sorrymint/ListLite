<script lang="ts">
	let { url }: { url: string | null } = $props();
	let failedUrl = $state<string | null>(null);
</script>

<span class="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full">
	{#if url && url !== failedUrl}
		<img src={url} alt="" class="h-full w-full object-cover" onerror={() => (failedUrl = url)} />
	{:else}
		<svg aria-hidden="true" class="h-6 w-6 text-slate-700" fill="currentColor" viewBox="0 0 24 24">
			<path
				d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"
			/>
		</svg>
	{/if}
</span>
