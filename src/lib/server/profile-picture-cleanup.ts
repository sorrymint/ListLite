import type { SupabaseClient } from '@supabase/supabase-js';

export async function removeUserProfilePictures(
	client: SupabaseClient,
	userId: string
): Promise<void> {
	for (const bucket of ['profile-picture-staging', 'profile-pictures']) {
		for (;;) {
			const { data, error: listError } = await client.storage
				.from(bucket)
				.list(userId, { limit: 100 });
			if (listError) throw listError;
			if (data.length === 0) break;
			const { error: removalError } = await client.storage
				.from(bucket)
				.remove(data.map((object) => `${userId}/${object.name}`));
			if (removalError) throw removalError;
		}
	}
}
