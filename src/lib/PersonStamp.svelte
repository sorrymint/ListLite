<script lang="ts">
	import Avatar from './Avatar.svelte';

	let {
		label,
		name,
		time,
		avatarUrl = null,
		former = false,
		unknown = false
	}: {
		label: string;
		name: string;
		time?: string;
		avatarUrl?: string | null;
		former?: boolean;
		unknown?: boolean;
	} = $props();
</script>

<div class="flex items-center gap-3">
	<div class="scale-75">
		<Avatar url={unknown || former ? null : avatarUrl} />
	</div>
	<p class="text-sm text-slate-600">
		<span class="font-medium text-slate-900">{label}</span>
		{#if unknown}
			<span>Unknown</span>
		{:else if former}
			<span>Former member</span>
		{:else}
			<span>{name}</span>
		{/if}
		{#if time}
			<span class="text-slate-400"> &middot; </span>
			<span>{time}</span>
		{/if}
	</p>
</div>
