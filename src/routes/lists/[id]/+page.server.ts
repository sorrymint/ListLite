import { error, redirect } from '@sveltejs/kit';
import { getListMembers } from '#lib/server/list-members.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const { data, error: userError } = await locals.supabase.auth.getUser();

	if (userError || !data.user) {
		redirect(303, '/auth');
	}

	const { data: list, error: listError } = await locals.supabase
		.from('lists')
		.select('id, name, owner_id, created_at, updated_at')
		.eq('id', params.id)
		.maybeSingle();

	if (listError || !list) {
		error(404, 'List not found');
	}

	// Check if user has access
	const { data: isMember, error: memberError } = await locals.supabase.rpc('is_list_member', {
		target_list_id: params.id
	});

	if (memberError) {
		console.error('Error checking list access:', memberError);
		error(500, 'Could not check list access');
	}
	if (!isMember) {
		error(403, 'Access denied');
	}

	const [activeResult, deletedResult] = await Promise.all([
		locals.supabase
			.from('tasks')
			.select(
				'id, title, is_complete, created_at, updated_at, deleted, deleted_at, priority, due_on, due_at, has_body'
			)
			.eq('list_id', params.id)
			.eq('deleted', false)
			.order('created_at', { ascending: false }),
		locals.supabase
			.from('tasks')
			.select(
				'id, title, is_complete, created_at, updated_at, deleted, deleted_at, priority, due_on, due_at, has_body'
			)
			.eq('list_id', params.id)
			.eq('deleted', true)
			.order('deleted_at', { ascending: false })
	]);

	if (activeResult.error || deletedResult.error) {
		console.error('Error loading tasks:', activeResult.error || deletedResult.error);
		error(500, 'Could not load tasks');
	}

	let membersList;
	try {
		membersList = await getListMembers(locals.supabase, params.id, list.owner_id);
	} catch (memberError) {
		console.error('Error loading list members:', memberError);
		error(500, 'Could not load list members');
	}

	const isOwner = list.owner_id === data.user.id;

	return {
		user: data.user,
		list,
		tasks: activeResult.data,
		deletedTasks: deletedResult.data,
		members: membersList,
		isOwner
	};
};
