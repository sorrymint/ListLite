import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const { data, error: userError } = await locals.supabase.auth.getUser();
	if (userError || !data.user) redirect(303, '/auth');

	const { data: list, error: listError } = await locals.supabase
		.from('lists')
		.select('id')
		.eq('id', params.id)
		.maybeSingle();
	if (listError || !list) error(404, 'List not found');

	const { data: isMember, error: memberError } = await locals.supabase.rpc('is_list_member', {
		target_list_id: params.id
	});
	if (memberError) {
		console.error('Error checking list access:', memberError);
		error(500, 'Could not check list access');
	}
	if (!isMember) error(403, 'Access denied');

	const { data: task, error: taskError } = await locals.supabase
		.from('tasks')
		.select('id, title')
		.eq('id', params.taskId)
		.eq('list_id', list.id)
		.eq('deleted', false)
		.maybeSingle();
	if (taskError) {
		if (taskError.code === '22P02') error(404, 'Task not found');
		console.error('Error loading task:', taskError);
		error(500, 'Could not load task');
	}
	if (!task) error(404, 'Task not found');

	return { list, task };
};
