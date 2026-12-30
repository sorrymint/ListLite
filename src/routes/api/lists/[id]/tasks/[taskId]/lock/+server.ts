import { error, json } from '@sveltejs/kit';
import { getListMembers } from '#lib/server/list-members.js';
import { requireTaskAccess } from '#lib/server/task-access.js';
import { isUuid } from '#lib/task-details.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals }) => {
	await requireTaskAccess(locals, params.id);
	if (!isUuid(params.taskId)) error(404, 'Task not found');

	const { data, error: lockError } = await locals.supabase.rpc('acquire_task_lock', {
		target_list_id: params.id,
		target_task_id: params.taskId
	});
	if (lockError) {
		if (lockError.code === '42501') error(403, 'Access denied');
		console.error('Error acquiring task lock:', lockError);
		error(500, 'Could not open task for editing');
	}
	const lock = data?.[0];
	if (lock?.status === 'missing') error(404, 'Task not found');
	if (
		lock?.status === 'acquired' &&
		isUuid(lock.lock_token) &&
		typeof lock.expires_at === 'string'
	) {
		return json({ token: lock.lock_token, expiresAt: lock.expires_at });
	}
	if (lock?.status === 'locked' && isUuid(lock.holder_id)) {
		const { data: list, error: listError } = await locals.supabase
			.from('lists')
			.select('owner_id')
			.eq('id', params.id)
			.maybeSingle();
		if (listError || !list) {
			console.error('Error loading locked task list:', listError);
			error(500, 'Could not identify task editor');
		}
		let members;
		try {
			members = await getListMembers(locals.supabase, params.id, list.owner_id);
		} catch (memberError) {
			console.error('Error loading task editor:', memberError);
			error(500, 'Could not identify task editor');
		}
		const holder = members.find((member) => member.user_id === lock.holder_id);
		return json(
			{
				message: 'Task is being edited',
				holderName: holder?.profiles?.display_name ?? 'Former member'
			},
			{ status: 409 }
		);
	}
	console.error('Unexpected task lock result:', data);
	error(500, 'Could not open task for editing');
};

async function updateLock(
	method: 'renew_task_lock' | 'release_task_lock',
	{ params, request, locals }: Parameters<RequestHandler>[0]
) {
	await requireTaskAccess(locals, params.id);
	if (!isUuid(params.taskId)) error(404, 'Task not found');
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		error(400, 'Invalid JSON');
	}
	if (!body || typeof body !== 'object' || !('token' in body) || !isUuid(body.token)) {
		error(400, 'Invalid edit lock');
	}
	const { data, error: lockError } = await locals.supabase.rpc(method, {
		target_list_id: params.id,
		target_task_id: params.taskId,
		target_token: body.token
	});
	if (lockError) {
		if (lockError.code === '42501') error(403, 'Access denied');
		console.error('Error updating task lock:', lockError);
		error(500, 'Could not update task lock');
	}
	if (!data) error(409, 'Your edit lock was lost.');
	return json({ success: true });
}

export const PATCH: RequestHandler = (event) => updateLock('renew_task_lock', event);
export const DELETE: RequestHandler = (event) => updateLock('release_task_lock', event);
