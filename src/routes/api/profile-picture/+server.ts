import { SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL } from '$app/env/private';
import { createClient } from '@supabase/supabase-js';
import { error, json } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { isLocalSupabase } from '#lib/server/local-supabase.js';
import { processProfilePicture, ProfilePictureError } from '#lib/server/profile-picture.js';
import type { RequestHandler } from './$types';

const STAGING_BUCKET = 'profile-picture-staging';
const FINAL_BUCKET = 'profile-pictures';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!isLocalSupabase(SUPABASE_URL))
		error(404, 'Profile picture saving is only available locally.');
	const { data: auth, error: authError } = await locals.supabase.auth.getUser();
	if (authError || !auth.user) error(401, 'Not authenticated.');
	if (!SUPABASE_SERVICE_ROLE_KEY) {
		console.error('Profile picture processing requires SUPABASE_SERVICE_ROLE_KEY.');
		error(503, 'Profile picture saving is unavailable.');
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		error(400, 'Invalid request.');
	}
	if (typeof body !== 'object' || body === null || !('uploadId' in body) || !('crop' in body)) {
		error(400, 'Upload ID and crop are required.');
	}
	const { uploadId, crop } = body;
	if (typeof uploadId !== 'string' || !UUID.test(uploadId)) error(400, 'Invalid upload ID.');

	const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
		auth: { autoRefreshToken: false, persistSession: false }
	});
	const stagingPath = `${auth.user.id}/${uploadId}`;
	let cleanupFailed = false;
	try {
		const { data: original, error: downloadError } = await locals.supabase.storage
			.from(STAGING_BUCKET)
			.download(stagingPath);
		if (downloadError || !original) {
			console.error('Profile picture staging download failed:', downloadError);
			error(400, 'The uploaded picture could not be found.');
		}

		let output: Buffer;
		try {
			output = await processProfilePicture(Buffer.from(await original.arrayBuffer()), crop);
		} catch (cause) {
			if (cause instanceof ProfilePictureError) error(400, cause.message);
			throw cause;
		}

		const { data: profile, error: profileError } = await admin
			.from('profiles')
			.select('avatar_path')
			.eq('id', auth.user.id)
			.single();
		if (profileError || !profile) {
			console.error('Profile picture profile lookup failed:', profileError);
			error(500, 'Could not load your profile.');
		}
		const previous: string | null = profile.avatar_path;
		const finalPath = `${auth.user.id}/${randomUUID()}.webp`;
		const { error: uploadError } = await admin.storage
			.from(FINAL_BUCKET)
			.upload(finalPath, output, {
				contentType: 'image/webp',
				upsert: false
			});
		if (uploadError) {
			console.error('Profile picture output upload failed:', uploadError);
			error(500, 'Could not save your picture.');
		}

		let update = admin.from('profiles').update({ avatar_path: finalPath }).eq('id', auth.user.id);
		update =
			previous === null ? update.is('avatar_path', null) : update.eq('avatar_path', previous);
		const { data: updated, error: updateError } = await update.select('avatar_path').maybeSingle();
		if (updateError || !updated) {
			const { error: removalError } = await admin.storage.from(FINAL_BUCKET).remove([finalPath]);
			if (removalError)
				console.error('Failed to clean up unreferenced profile picture:', removalError);
			if (updateError) {
				console.error('Profile picture profile update failed:', updateError);
				error(500, 'Could not update your profile picture.');
			}
			error(409, 'Your picture changed in another request. Please try again.');
		}
		if (previous) {
			const { error: removalError } = await admin.storage.from(FINAL_BUCKET).remove([previous]);
			if (removalError) {
				console.error('Failed to remove previous profile picture:', removalError);
				cleanupFailed = true;
			}
		}
	} finally {
		const { error: removalError } = await admin.storage.from(STAGING_BUCKET).remove([stagingPath]);
		if (removalError) {
			console.error('Failed to remove staged profile picture:', removalError);
			cleanupFailed = true;
		}
	}

	return json({
		saved: true,
		warning: cleanupFailed ? 'Your picture was saved, but temporary file cleanup failed.' : null
	});
};
