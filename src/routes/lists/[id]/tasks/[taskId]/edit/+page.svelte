<script lang="ts">
	import { beforeNavigate, goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import type { PageData } from './$types';
	import DueDateFields from '#lib/DueDateFields.svelte';
	import MarkdownEditor from '#lib/MarkdownEditor.svelte';
	import PersonStamp from '#lib/PersonStamp.svelte';
	import PriorityPicker from '#lib/PriorityPicker.svelte';
	import type { TaskPriority } from '#lib/task-details.js';

	let { data }: { data: PageData } = $props();
	let title = $state('');
	let savedTitle = $state('');
	let priority = $state<TaskPriority>('medium');
	let savedPriority = $state<TaskPriority>('medium');
	let dueDate = $state('');
	let savedDueDate = $state('');
	let dueTime = $state('');
	let savedDueTime = $state('');
	let body = $state('');
	let savedBody = $state('');
	let ready = $state(false);
	let lockToken = $state<string | null>(null);
	let saving = $state(false);
	let saveError = $state('');
	let localTime = $state(false);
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

	const taskPath = $derived(
		resolve('/api/lists/[id]/tasks/[taskId]', { id: data.list.id, taskId: data.task.id })
	);
	const listPath = $derived(resolve('/lists/[id]', { id: data.list.id }));
	const transferKey = $derived(`litelist:task-lock:${data.list.id}:${data.task.id}`);
	const noticeKey = $derived(`litelist:task-lock-notice:${data.list.id}`);

	function localDateTime(value: string) {
		const date = new Date(value);
		const pad = (part: number) => String(part).padStart(2, '0');
		return {
			date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
			time: `${pad(date.getHours())}:${pad(date.getMinutes())}`
		};
	}

	function resetDraft() {
		const timed = data.task.due_at ? localDateTime(data.task.due_at) : null;
		title = savedTitle = data.task.title;
		body = savedBody = data.task.body;
		priority = savedPriority = data.task.priority;
		dueDate = savedDueDate = timed?.date ?? data.task.due_on ?? '';
		dueTime = savedDueTime = timed?.time ?? '';
	}

	async function releaseLock(token: string) {
		try {
			const response = await fetch(`${taskPath}/lock`, {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ token }),
				keepalive: true
			});
			if (!response.ok && response.status !== 409 && response.status !== 404) {
				console.error('Could not release task lock:', response.status);
			}
		} catch (error) {
			console.error('Could not release task lock:', error);
		}
	}

	onMount(() => {
		let disposed = false;
		let renewing = false;
		localTime = true;

		async function start() {
			try {
				let token = sessionStorage.getItem(transferKey);
				sessionStorage.removeItem(transferKey);
				if (token) {
					const response = await fetch(`${taskPath}/lock`, {
						method: 'PATCH',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ token })
					});
					if (!response.ok) {
						if (response.status !== 409) throw new Error('Could not verify the edit lock.');
						token = null;
					}
				}
				if (!token) {
					const response = await fetch(`${taskPath}/lock`, { method: 'POST' });
					const result = await response.json();
					if (response.status === 409) {
						sessionStorage.setItem(noticeKey, JSON.stringify({ holderName: result.holderName }));
						await goto(listPath);
						return;
					}
					if (!response.ok || typeof result.token !== 'string') {
						throw new Error(result.message || 'Could not open task for editing.');
					}
					token = result.token;
				}
				if (!token) throw new Error('Could not open task for editing.');
				if (disposed) {
					await releaseLock(token);
					return;
				}
				lockToken = token;
				await invalidateAll();
				if (disposed) return;
				resetDraft();
				ready = true;
			} catch (error) {
				console.error('Error opening task:', error);
				if (lockToken) {
					const token = lockToken;
					lockToken = null;
					await releaseLock(token);
				}
				if (!disposed)
					saveError = error instanceof Error ? error.message : 'Could not open task for editing.';
			}
		}

		async function renew() {
			if (!lockToken || renewing || saving) return;
			renewing = true;
			const token = lockToken;
			try {
				const response = await fetch(`${taskPath}/lock`, {
					method: 'PATCH',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ token })
				});
				if (response.status === 409) {
					lockToken = null;
					saveError = 'Your edit lock was lost. Copy your changes before leaving.';
				} else if (!response.ok) {
					saveError = 'Could not renew the edit lock. Your draft is still here.';
				}
			} catch (error) {
				console.error('Error renewing task lock:', error);
				if (!disposed) saveError = 'Could not renew the edit lock. Your draft is still here.';
			} finally {
				renewing = false;
			}
		}

		void start();
		const timer = setInterval(renew, 30_000);
		const leave = () => {
			if (lockToken) {
				const token = lockToken;
				lockToken = null;
				void releaseLock(token);
			}
		};
		window.addEventListener('pagehide', leave);
		return () => {
			disposed = true;
			clearInterval(timer);
			window.removeEventListener('pagehide', leave);
			leave();
		};
	});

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
		if (saving || !ready || !lockToken || !trimmedTitle || !hasChanges) return;

		let dueOn: string | null = dueDate || null;
		let dueAt: string | null = null;
		if (dueDate && dueTime) {
			if (dueDate === savedDueDate && dueTime === savedDueTime && data.task.due_at) {
				dueAt = data.task.due_at;
			} else {
				const date = new Date(`${dueDate}T${dueTime}:00`);
				if (
					!Number.isFinite(date.getTime()) ||
					localDateTime(date.toISOString()).date !== dueDate ||
					localDateTime(date.toISOString()).time !== dueTime
				) {
					saveError = 'Please choose a valid local date and time.';
					return;
				}
				dueAt = date.toISOString();
			}
			dueOn = null;
		}

		saving = true;
		saveError = '';
		try {
			const response = await fetch(taskPath, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					title: trimmedTitle,
					body,
					priority,
					due_on: dueOn,
					due_at: dueAt,
					lock_token: lockToken
				})
			});
			if (!response.ok) {
				const body = await response.json();
				saveError =
					typeof body?.message === 'string'
						? body.message
						: 'Could not save task. Please try again.';
				if (response.status === 409) lockToken = null;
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
		savedBody = body;
		savedPriority = priority;
		savedDueDate = dueDate;
		savedDueTime = dueTime;
		lockToken = null;
		try {
			await goto(resolve('/lists/[id]', { id: data.list.id }), { invalidateAll: true });
		} catch (error) {
			console.error('Error returning to list:', error);
			saveError = 'The task was saved, but the list could not be opened.';
		}
	}

	function person(id: string | null) {
		return data.members.find((member) => member.user_id === id);
	}

	function stampTime(value: string | null) {
		return localTime && value
			? new Date(value).toLocaleString(undefined, {
					year: 'numeric',
					month: 'short',
					day: 'numeric',
					hour: 'numeric',
					minute: '2-digit'
				})
			: undefined;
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
					disabled={saving || !ready || !lockToken || !title.trim() || !hasChanges}
					class="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
				>
					{saving ? 'Saving...' : 'Save'}
				</button>
			</div>
		</div>
	</header>

	<main class="mx-auto max-w-2xl px-4 py-6 sm:py-8">
		<form id="edit-task" onsubmit={saveTask}>
			<fieldset disabled={saving || !ready}>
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
			</fieldset>

			{#if saveError}
				<p role="alert" class="mt-2 text-sm text-red-600">{saveError}</p>
			{/if}

			<div class="mt-8 border-t border-slate-200 pt-5">
				<PersonStamp
					label="Created by"
					name={person(data.task.created_by)?.profiles?.display_name ?? ''}
					time={stampTime(data.task.created_at)}
					avatarUrl={person(data.task.created_by)?.avatar_url ?? null}
					unknown={!data.task.created_by}
					former={!!data.task.created_by && !person(data.task.created_by)}
				/>
				<div class="mt-3">
					{#if data.task.edited_at}
						<PersonStamp
							label="Last edited by"
							name={person(data.task.edited_by)?.profiles?.display_name ?? ''}
							time={stampTime(data.task.edited_at)}
							avatarUrl={person(data.task.edited_by)?.avatar_url ?? null}
							former={!data.task.edited_by || !person(data.task.edited_by)}
						/>
					{:else}
						<p class="pl-[52px] text-sm text-slate-500">Not edited yet</p>
					{/if}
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
