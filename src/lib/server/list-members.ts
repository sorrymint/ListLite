import type { SupabaseClient } from '@supabase/supabase-js';
import { getAvatarUrls } from './avatar-urls.js';

export async function getListMembers(supabase: SupabaseClient, listId: string, ownerId: string) {
	const { data: members, error: membersError } = await supabase
		.from('list_members')
		.select('user_id')
		.eq('list_id', listId);
	if (membersError) throw membersError;

	const ids = [...new Set([ownerId, ...members.map((member) => member.user_id)])];
	const { data: profiles, error: profilesError } = await supabase
		.from('profiles')
		.select('id, display_name')
		.in('id', ids);
	if (profilesError) throw profilesError;
	const avatars = await getAvatarUrls(supabase, ids);
	return ids.map((id) => ({
		user_id: id,
		profiles: profiles.find((profile) => profile.id === id) ?? null,
		avatar_url: avatars.get(id) ?? null
	}));
}
