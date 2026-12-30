<script lang="ts">
	import { beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { PageData } from './$types';
	import DueDateFields from '#lib/DueDateFields.svelte';
	import MarkdownEditor from '#lib/MarkdownEditor.svelte';
	import PersonStamp from '#lib/PersonStamp.svelte';
	import PriorityPicker from '#lib/PriorityPicker.svelte';
	import type { TaskPriority } from '#lib/task-details.js';

	let { data }: { data: PageData } = $props();
	let title = $derived(data.task.title);
	let savedTitle = $derived(data.task.title);
	let priority = $state<TaskPriority>('medium');
	let savedPriority = $state<TaskPriority>('medium');
	let dueDate = $state('2027-01-04');
	let savedDueDate = $state('2027-01-04');
	let dueTime = $state('12:30');
	let savedDueTime = $state('12:30');
	let body = $state(`## Options

- [Taco place](https://example.com)
- **Noodle bar**`);
	let savedBody = $state(`## Options

- [Taco place](https://example.com)
- **Noodle bar**`);
	let saving = $state(false);
	let saveError = $state('');
	const hasChanges = $derived(
		title !== savedTitle ||
			priority !== savedPriority ||
			dueDate !== savedDueDate ||
			dueTime !== savedDueTime ||
			body !== savedBody
	);
	let confirmDiscardDialog: HTMLDialogElement;
	let pendingNavigation: { type: 'history'; delta: number } | { type: 'goto'; url: URL } | null =
		null;

	beforeNavigate((navigation) => {
		if (saving) {
			navigation.cancel();
			if (!navigation.willUnload) saveError = 'Please wait for the task to finish saving.';
			return;
		}
		if (!hasChanges) return;
		if (navigation.willUnload) {
			navigation.cancel();
			return;
		}
		navigation.cancel();
		if (navigation.type === 'popstate') {
			pendingNavigation = { type: 'history', delta: navigation.delta };
		} else if (navigation.to) {
			pendingNavigation = { type: 'goto', url: navigation.to.url };
		} else {
			console.error('Cannot determine navigation destination');
			saveError = 'Could not leave this page. Please try again.';
			return;
		}
		if (!confirmDiscardDialog.open) confirmDiscardDialog.showModal();
	});

	async function discardChanges() {
		const destination = pendingNavigation;
		confirmDiscardDialog.close();
		if (!destination) return;

		title = savedTitle;
		priority = savedPriority;
		dueDate = savedDueDate;
		dueTime = savedDueTime;
		body = savedBody;
		if (destination.type === 'history') {
			history.go(destination.delta);
			return;
		}
		try {
			// The destination is the URL supplied by SvelteKit's navigation interceptor.
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			await goto(destination.url);
		} catch (error) {
			console.error('Error leaving task:', error);
			saveError = 'Could not leave this page. Please try again.';
		}
	}

	async function saveTask(event: SubmitEvent) {
		event.preventDefault();
		const trimmedTitle = title.trim();
		if (saving || !trimmedTitle) return;
		if (trimmedTitle === savedTitle) return;

		saving = true;
		saveError = '';
		try {
			const response = await fetch(
				resolve('/api/lists/[id]/tasks/[taskId]', {
					id: data.list.id,
					taskId: data.task.id
				}),
				{
					method: 'PATCH',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ title: trimmedTitle })
				}
			);
			if (!response.ok) {
				const body = await response.json();
				saveError =
					typeof body?.message === 'string'
						? body.message
						: 'Could not save task. Please try again.';
				return;
			}
		} catch (error) {
			console.error('Error saving task:', error);
			saveError = 'Could not save task. Please try again.';
			return;
		} finally {
			saving = false;
		}

		title = trimmedTitle;
		savedTitle = trimmedTitle;
		try {
			await goto(resolve('/lists/[id]', { id: data.list.id }), { invalidateAll: true });
		} catch (error) {
			console.error('Error returning to list:', error);
			saveError = 'The task was saved, but the list could not be opened.';
		}
	}

	function handleEditorKeydown(event: KeyboardEvent) {
		if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
			event.preventDefault();
			saveTask(new SubmitEvent('submit', { cancelable: true }));
		}
	}
</script>

<svelte:head>
	<title>Edit Task - LiteList</title>
</svelte:head>

<div class="min-h-screen bg-slate-50">
	<header class="border-b border-slate-200 bg-white">
		<div class="mx-auto flex max-w-2xl items-center justify-between gap-4 px-4 py-4 sm:py-6">
			<h1 class="text-2xl font-bold text-slate-900 sm:text-3xl">Edit Task</h1>
			<div class="flex items-center gap-2">
				<a
					href={resolve('/lists/[id]', { id: data.list.id })}
					class="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100"
				>
					Back to list
				</a>
				<button
					type="submit"
					form="edit-task"
					disabled={saving || !title.trim() || title.trim() === savedTitle}
					class="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
				>
					{saving ? 'Saving...' : 'Save'}
				</button>
			</div>
		</div>
	</header>

	<main class="mx-auto max-w-2xl px-4 py-6 sm:py-8">
		<form id="edit-task" onsubmit={saveTask}>
			<label for="task-title" class="mb-2 block text-sm font-semibold text-slate-700">
				Task Title
			</label>
			<input
				id="task-title"
				type="text"
				bind:value={title}
				maxlength="500"
				disabled={saving}
				class="w-full rounded-lg border-slate-300 bg-white focus:border-teal-500 focus:ring-teal-500 disabled:opacity-50"
			/>

			<div class="mt-6 grid gap-5 sm:grid-cols-[1fr_1.7fr]">
				<PriorityPicker bind:value={priority} />
				<DueDateFields bind:dueDate bind:dueTime />
			</div>

			<div class="mt-6">
				<MarkdownEditor bind:value={body} onkeydown={handleEditorKeydown} />
			</div>

			{#if saveError}
				<p role="alert" class="mt-2 text-sm text-red-600">{saveError}</p>
			{/if}

			<div class="mt-8 border-t border-slate-200 pt-5">
				<PersonStamp
					label="Created by"
					name="Alex Rivera"
					time="Dec 30, 2026, 2:14 PM"
					avatarUrl={null}
				/>
				<div class="mt-3">
					<PersonStamp
						label="Last edited by"
						name="Sam Chen"
						time="Jan 2, 2027, 9:03 AM"
						avatarUrl={null}
					/>
				</div>
			</div>
		</form>

		<dialog
			aria-labelledby="confirm-discard-heading"
			aria-describedby="confirm-discard-description"
			onclose={() => (pendingNavigation = null)}
			class="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-lg bg-white p-6 shadow-xl backdrop:bg-slate-950/50"
			{@attach (element) => {
				confirmDiscardDialog = element;
			}}
		>
			<h2 id="confirm-discard-heading" class="text-lg font-bold text-slate-900">
				Discard changes?
			</h2>
			<p id="confirm-discard-description" class="mt-2 text-sm text-slate-600">
				Are you sure? Your changes to this task will not be saved.
			</p>
			<div class="mt-6 flex justify-end gap-3">
				<button
					type="button"
					onclick={() => confirmDiscardDialog.close()}
					class="rounded-lg px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
				>
					Cancel
				</button>
				<button
					type="button"
					onclick={discardChanges}
					class="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
				>
					Discard changes
				</button>
			</div>
		</dialog>
	</main>
</div>
