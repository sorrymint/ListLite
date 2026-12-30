import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '$app/env/private';
import { error, redirect } from '@sveltejs/kit';
import { isLocalSupabase } from '#lib/server/local-supabase.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const { data, error: userError } = await locals.supabase.auth.getUser();

	if (userError || !data.user) {
		redirect(303, '/auth');
	}

	if (!isLocalSupabase(SUPABASE_URL)) {
		return { user: data.user, avatarUrl: null, avatarError: null, profilePictureConfig: null };
	}

	const { data: profile, error: profileError } = await locals.supabase
		.from('profiles')
		.select('avatar_path')
		.eq('id', data.user.id)
		.single();
	if (profileError || !profile) {
		console.error('Unable to load account profile:', profileError);
		error(500, 'Could not load your profile.');
	}

	let avatarUrl: string | null = null;
	let avatarError: string | null = null;
	if (profile.avatar_path) {
		const { data: signed, error: signingError } = await locals.supabase.storage
			.from('profile-pictures')
			.createSignedUrl(profile.avatar_path, 300);
		if (signingError || !signed) {
			console.error('Unable to load profile picture:', signingError);
			avatarError = 'Could not load your profile picture.';
		} else {
			avatarUrl = signed.signedUrl;
		}
	}

	return {
		user: data.user,
		avatarUrl,
		avatarError,
		profilePictureConfig: { url: SUPABASE_URL, publishableKey: SUPABASE_PUBLISHABLE_KEY }
	};
};
