import { SUPABASE_URL } from '$app/env/private';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isLocalSupabase } from './local-supabase.js';

// Avatars are decorative, so failures are logged and the affected users get no URL.
export async function getAvatarUrls(
	supabase: SupabaseClient,
	userIds: string[]
): Promise<Map<string, string>> {
	const urls = new Map<string, string>();
	if (!isLocalSupabase(SUPABASE_URL)) return urls;

	const { data: profiles, error: profileError } = await supabase
		.from('profiles')
		.select('id, avatar_path')
		.in('id', userIds)
		.not('avatar_path', 'is', null);
	if (profileError) {
		console.error('Unable to load profile picture paths:', profileError);
		return urls;
	}
	if (profiles.length === 0) return urls;

	const { data: signed, error: signingError } = await supabase.storage
		.from('profile-pictures')
		.createSignedUrls(
			profiles.map((profile) => profile.avatar_path),
			300
		);
	if (signingError) {
		console.error('Unable to sign profile pictures:', signingError);
		return urls;
	}

	for (const profile of profiles) {
		const match = signed.find((entry) => entry.path === profile.avatar_path);
		if (match?.signedUrl) {
			urls.set(profile.id, match.signedUrl);
		} else {
			console.error('Unable to sign profile picture:', match?.error);
		}
	}
	return urls;
}
