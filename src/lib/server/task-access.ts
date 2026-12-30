import { error } from '@sveltejs/kit';

export async function requireTaskAccess(locals: App.Locals, listId: string) {
	const { data: user, error: userError } = await locals.supabase.auth.getUser();
	if (userError || !user.user) error(401, 'Unauthorized');

	const { data: isMember, error: memberError } = await locals.supabase.rpc('is_list_member', {
		target_list_id: listId
	});
	if (memberError) {
		if (memberError.code === '22P02') error(404, 'List not found');
		console.error('Error checking list access:', memberError);
		error(500, 'Could not check list access');
	}
	if (!isMember) error(403, 'Access denied');
	return user.user;
}
