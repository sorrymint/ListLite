<script lang="ts">
	let {
		dueDate = $bindable(''),
		dueTime = $bindable('')
	}: {
		dueDate?: string;
		dueTime?: string;
	} = $props();

	const clearDueDate = () => {
		dueDate = '';
		dueTime = '';
	};
</script>

<div class="grid gap-4 sm:grid-cols-2">
	<label class="block">
		<span class="mb-2 block text-sm font-semibold text-slate-700">Due date</span>
		<input
			type="date"
			bind:value={dueDate}
			oninput={(event) => {
				if (!event.currentTarget.value) dueTime = '';
			}}
			class="min-h-11 w-full rounded-lg border-slate-300 bg-white focus:border-teal-500 focus:ring-teal-500"
		/>
	</label>
	<div>
		<label class="block">
			<span class="mb-2 block text-sm font-semibold text-slate-700">Time (optional)</span>
			<input
				type="time"
				bind:value={dueTime}
				disabled={!dueDate}
				class="min-h-11 w-full rounded-lg border-slate-300 bg-white focus:border-teal-500 focus:ring-teal-500 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
			/>
		</label>
		{#if dueDate || dueTime}
			<button
				type="button"
				onclick={clearDueDate}
				class="mt-2 ml-auto block text-sm font-semibold text-slate-600 hover:text-slate-900"
			>
				Clear
			</button>
		{/if}
	</div>
</div>
