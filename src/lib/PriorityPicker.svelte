<script lang="ts">
	import type { TaskPriority } from './task-details';

	let { value = $bindable<TaskPriority>('medium') }: { value?: TaskPriority } = $props();

	const options: { value: TaskPriority; label: string }[] = [
		{ value: 'low', label: 'Low' },
		{ value: 'medium', label: 'Medium' },
		{ value: 'high', label: 'High' }
	];
</script>

<fieldset>
	<legend class="mb-2 text-sm font-semibold text-slate-700">Priority</legend>
	<div class="grid grid-cols-3 rounded-lg border border-slate-300 bg-slate-100 p-1">
		{#each options as option (option.value)}
			<label
				class={[
					'cursor-pointer rounded-md px-3 py-2 text-center text-sm font-semibold transition-colors focus-within:ring-2 focus-within:ring-teal-500',
					value === option.value
						? 'bg-white text-slate-900 shadow-sm'
						: 'text-slate-500 hover:text-slate-700'
				]}
			>
				<input
					type="radio"
					name="priority"
					value={option.value}
					bind:group={value}
					class="sr-only"
				/>
				{option.label}
			</label>
		{/each}
	</div>
</fieldset>
