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

	const initials = $derived(
		name
			.split(' ')
			.filter(Boolean)
			.map((part) => part[0])
			.join('')
			.slice(0, 2)
			.toUpperCase()
	);
</script>

<div class="flex items-center gap-3">
	{#if !unknown && !former}
		<div class="scale-75">
			<Avatar url={avatarUrl} />
		</div>
	{:else}
		<div
			class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-600"
		>
			{former ? initials : '?'}
		</div>
	{/if}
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
