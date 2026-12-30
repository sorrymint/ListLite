import { SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL } from '$app/env/private';
import { createClient, isAuthSessionMissingError } from '@supabase/supabase-js';
import { error, fail, redirect } from '@sveltejs/kit';
import { isLocalSupabase } from '#lib/server/local-supabase.js';
import { removeUserProfilePictures } from '#lib/server/profile-picture-cleanup.js';
import type { Actions, PageServerLoad } from './$types';

function safeRedirect(value: FormDataEntryValue | null): string {
	const origin = 'http://redirect.invalid';
	if (typeof value !== 'string' || !value.startsWith('/') || !URL.canParse(value, origin)) {
		return '/lists';
	}
	const destination = new URL(value, origin);
	if (destination.origin !== origin || destination.pathname.startsWith('//')) return '/lists';
	return destination.pathname + destination.search + destination.hash;
}

export const load: PageServerLoad = async ({ locals, url }) => {
	const { data, error } = await locals.supabase.auth.getUser();
	if (error && !isAuthSessionMissingError(error)) {
		console.error('Unable to verify the Supabase session:', error);
		throw new Error('Unable to verify your session. Check the Supabase connection and try again.');
	}
	if (data.user) {
		redirect(303, safeRedirect(url.searchParams.get('redirectTo')));
	}
	return {
		user: null,
		passwordUpdated: url.searchParams.get('password') === 'updated',
		redirectTo: url.searchParams.get('redirectTo')
	};
};

function credentials(form: FormData) {
	const email = form.get('email');
	const password = form.get('password');
	if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
		return null;
	}
	return { email: email.trim(), password };
}

export const actions: Actions = {
	signOut: async ({ locals }) => {
		const { error: signOutError } = await locals.supabase.auth.signOut({ scope: 'local' });
		if (signOutError) {
			console.error('Supabase sign-out failed:', signOutError);
			error(500, 'Could not sign out. Please try again.');
		}
		redirect(303, '/auth');
	},
	deleteAccount: async ({ locals }) => {
		const { data, error: userError } = await locals.supabase.auth.getUser();
		if (userError || !data.user) {
			error(401, 'Not authenticated');
		}

		if (!SUPABASE_SERVICE_ROLE_KEY) {
			console.error('Cannot delete account because SUPABASE_SERVICE_ROLE_KEY is not configured.');
			error(500, 'Account deletion is unavailable. Please try again later.');
		}

		const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
			auth: { autoRefreshToken: false, persistSession: false }
		});
		if (isLocalSupabase(SUPABASE_URL)) {
			try {
				await removeUserProfilePictures(supabaseAdmin, data.user.id);
			} catch (cleanupError) {
				console.error('Profile picture cleanup before account deletion failed:', cleanupError);
				error(500, 'Could not remove your profile pictures. Please try again.');
			}
		}
		const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(data.user.id);
		if (deleteError) {
			console.error('Supabase account deletion failed:', deleteError);
			error(500, 'Could not delete account. Please try again.');
		}

		const { error: signOutError } = await locals.supabase.auth.signOut({ scope: 'local' });
		if (signOutError) {
			console.error('Sign-out after account deletion failed:', signOutError);
			error(500, 'Account deleted, but could not clear the local session.');
		}

		redirect(303, '/auth');
	},
	signIn: async ({ request, locals }) => {
		const form = await request.formData();
		const input = credentials(form);
		if (!input) return fail(400, { error: 'Enter your email and password.' });

		const { error } = await locals.supabase.auth.signInWithPassword(input);
		if (error) {
			console.error('Supabase sign-in failed:', error);
			return fail(400, { error: error.message });
		}

		redirect(303, safeRedirect(form.get('redirectTo')));
	},
	signUp: async ({ request, locals, url }) => {
		const form = await request.formData();
		const input = credentials(form);
		if (!input) return fail(400, { error: 'Enter your email and password.' });

		const confirmPassword = form.get('confirmPassword');
		if (typeof confirmPassword !== 'string' || confirmPassword !== input.password) {
			return fail(400, { error: 'Passwords do not match.' });
		}

		const displayName = form.get('displayName');
		if (typeof displayName !== 'string' || !displayName.trim() || displayName.trim().length > 100) {
			return fail(400, { error: 'Enter a display name of up to 100 characters.' });
		}

		const { data, error } = await locals.supabase.auth.signUp({
			...input,
			options: {
				emailRedirectTo: `${url.origin}/auth/callback`,
				data: { display_name: displayName.trim() }
			}
		});
		if (error) {
			console.error('Supabase sign-up failed:', error);
			return fail(400, { error: error.message });
		}
		if (!data.session) {
			return { message: 'Check your email for a confirmation link before signing in.' };
		}

		redirect(303, safeRedirect(form.get('redirectTo')));
	}
};
