<script lang="ts">
	import MarkdownView from './MarkdownView.svelte';
	import { TASK_BODY_LIMIT } from './task-details';

	let {
		value = $bindable(''),
		onkeydown
	}: {
		value?: string;
		onkeydown?: (event: KeyboardEvent) => void;
	} = $props();
	let activeTab = $state<'write' | 'preview'>('write');
</script>

<div>
	<div class="mb-2 flex items-end justify-between gap-3">
		<label for="task-description" class="text-sm font-semibold text-slate-700">Description</label>
		<div
			class="flex rounded-lg border border-slate-300 bg-slate-100 p-1"
			aria-label="Description mode"
		>
			<button
				type="button"
				onclick={() => (activeTab = 'write')}
				class={[
					'rounded-md px-3 py-1 text-sm font-semibold',
					activeTab === 'write' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
				]}
				aria-pressed={activeTab === 'write'}
			>
				Write
			</button>
			<button
				type="button"
				onclick={() => (activeTab = 'preview')}
				class={[
					'rounded-md px-3 py-1 text-sm font-semibold',
					activeTab === 'preview' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
				]}
				aria-pressed={activeTab === 'preview'}
			>
				Preview
			</button>
		</div>
	</div>

	{#if activeTab === 'write'}
		<textarea
			id="task-description"
			bind:value={
				() => value, (next) => (value = Array.from(next).slice(0, TASK_BODY_LIMIT).join(''))
			}
			rows="8"
			{onkeydown}
			class="w-full resize-y rounded-lg border-slate-300 bg-white font-mono text-sm leading-6 focus:border-teal-500 focus:ring-teal-500"
		></textarea>
	{:else}
		<div class="min-h-48 rounded-lg border border-slate-300 bg-white px-4 py-3">
			<MarkdownView markdown={value} />
		</div>
	{/if}

	<div class="mt-2 flex items-center justify-between gap-3 text-xs text-slate-500">
		<span>Markdown supported</span>
		<span>{Array.from(value).length.toLocaleString()} / {TASK_BODY_LIMIT.toLocaleString()}</span>
	</div>
</div>
