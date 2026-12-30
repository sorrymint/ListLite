<script lang="ts">
	import type { TaskPriority } from './task-details';

	let {
		task,
		now
	}: {
		task: {
			priority: TaskPriority;
			due_on: string | null;
			due_at: string | null;
			has_body: boolean;
			is_complete: boolean;
		};
		now: Date | null;
	} = $props();

	const due = $derived.by(() => {
		if (!now) return null;
		if (task.due_at) {
			const date = new Date(task.due_at);
			return {
				label: date.toLocaleString(undefined, {
					month: 'short',
					day: 'numeric',
					hour: 'numeric',
					minute: '2-digit'
				}),
				overdue: !task.is_complete && date.getTime() < now.getTime()
			};
		}
		if (task.due_on) {
			const date = new Date(`${task.due_on}T00:00:00Z`);
			const localDate = [
				String(now.getFullYear()).padStart(4, '0'),
				String(now.getMonth() + 1).padStart(2, '0'),
				String(now.getDate()).padStart(2, '0')
			].join('-');
			return {
				label: date.toLocaleDateString(undefined, {
					month: 'short',
					day: 'numeric',
					timeZone: 'UTC'
				}),
				overdue: !task.is_complete && localDate > task.due_on
			};
		}
		return null;
	});
</script>

{#if task.priority !== 'medium' || task.has_body || due}
	<div class="mt-1 flex flex-wrap items-center gap-2 text-xs">
		{#if task.priority !== 'medium'}
			<span
				class={[
					'rounded-full px-2 py-0.5 font-semibold',
					task.priority === 'high' ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-600'
				]}
			>
				{task.priority === 'high' ? 'High' : 'Low'}
			</span>
		{/if}
		{#if due}
			<span class={due.overdue ? 'font-semibold text-red-700' : 'text-slate-500'}>
				{#if due.overdue}Overdue ·
				{/if}{due.label}
			</span>
		{/if}
		{#if task.has_body}
			<span aria-label="Has description" class="text-base leading-none text-slate-500">≡</span>
		{/if}
	</div>
{/if}
