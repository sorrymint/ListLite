import { isAuthSessionMissingError } from '@supabase/supabase-js';
import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const { data, error: userError } = await locals.supabase.auth.getUser();

	if (userError && !isAuthSessionMissingError(userError)) {
		console.error('Unable to verify the Supabase session:', userError);
		error(503, 'Unable to verify your session. Please try again.');
	}

	if (data.user) {
		redirect(303, '/lists');
	}
};
