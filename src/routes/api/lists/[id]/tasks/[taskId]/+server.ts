import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const { data: user, error: userError } = await locals.supabase.auth.getUser();

	if (userError || !user.user) {
		return error(401, 'Unauthorized');
	}

	// Check if user is a list member
	const { data: isMember } = await locals.supabase.rpc('is_list_member', {
		target_list_id: params.id
	});

	if (!isMember) {
		return error(403, 'Access denied');
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return error(400, 'Invalid JSON');
	}

	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return error(400, 'Invalid task update');
	}

	const update: { title?: string; is_complete?: boolean } = {};
	if ('title' in body) {
		const { title } = body;
		if (typeof title !== 'string' || !title.trim()) {
			return error(400, 'Task title is required');
		}
		if (title.trim().length > 500) {
			return error(400, 'Task title must be 500 characters or less');
		}
		update.title = title.trim();
	}
	if ('is_complete' in body) {
		const { is_complete } = body;
		if (typeof is_complete !== 'boolean') {
			return error(400, 'Task completion state must be a boolean');
		}
		update.is_complete = is_complete;
	}
	if (!('title' in update) && !('is_complete' in update)) {
		return error(400, 'No task changes provided');
	}

	const { data: task, error: taskError } = await locals.supabase
		.from('tasks')
		.update(update)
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
