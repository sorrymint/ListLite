import { json, error } from '@sveltejs/kit';
import { isUuid, validateTaskDetails } from '#lib/task-details.js';
import { requireTaskAccess } from '#lib/server/task-access.js';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ params, request, locals }) => {
	await requireTaskAccess(locals, params.id);
	if (!isUuid(params.taskId)) error(404, 'Task not found');

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		error(400, 'Invalid JSON');
	}
	const input = validateTaskDetails(body);
	if (!input.data) error(400, input.error);

	const { data: result, error: saveError } = await locals.supabase.rpc('save_task', {
		target_list_id: params.id,
		target_task_id: params.taskId,
		target_token: input.data.lock_token,
		task_title: input.data.title,
		task_body: input.data.body,
		task_priority: input.data.priority,
		task_due_on: input.data.due_on,
		task_due_at: input.data.due_at
	});
	if (saveError) {
		if (saveError.code === '42501') error(403, 'Access denied');
		console.error('Error saving task:', saveError);
		error(500, 'Could not save task');
	}
	if (result === 'missing') error(404, 'Task not found');
	if (result === 'lock_lost')
		error(409, 'Your edit lock was lost. Copy your changes before leaving.');
	if (result !== 'saved') {
		console.error('Unexpected task save result:', result);
		error(500, 'Could not save task');
	}
	return json({ success: true });
};

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	await requireTaskAccess(locals, params.id);
	if (!isUuid(params.taskId)) error(404, 'Task not found');

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return error(400, 'Invalid JSON');
	}

	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return error(400, 'Invalid task update');
	}

	if (!('is_complete' in body) || typeof body.is_complete !== 'boolean') {
		return error(400, 'Task completion state must be a boolean');
	}
	if (Object.keys(body).some((key) => key !== 'is_complete')) {
		return error(400, 'Only completion state can be updated here');
	}

	const { data: task, error: taskError } = await locals.supabase
		.from('tasks')
		.update({ is_complete: body.is_complete })
		.eq('id', params.taskId)
		.eq('list_id', params.id)
		.eq('deleted', false)
		.select()
		.maybeSingle();

	if (taskError) {
		console.error('Error updating task:', taskError);
		return error(500, 'Could not update task');
	}

	if (!task) {
		return error(404, 'Task not found');
	}

	return json(task);
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const { data: user, error: userError } = await locals.supabase.auth.getUser();

	if (userError || !user.user) {
		return error(401, 'Unauthorized');
	}

	const { data: deleted, error: deleteError } = await locals.supabase.rpc('set_task_deleted', {
		target_list_id: params.id,
		target_task_id: params.taskId,
		target_deleted: true
	});

	if (deleteError) {
		console.error('Error deleting task:', deleteError);
		if (deleteError.code === '42501') return error(403, 'Access denied');
		return error(500, 'Could not delete task');
	}

	if (!deleted) return error(404, 'Task not found or already deleted');

	return json({ success: true });
};
