import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';

const url = process.env.SUPABASE_URL!;
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const password = `Test-${randomUUID()}-aA1!`;
const ids: string[] = [];
let admin: SupabaseClient;
let owner: { id: string; client: SupabaseClient };
let other: { id: string; client: SupabaseClient };

beforeAll(async () => {
	if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) {
		throw new Error('Profile picture storage tests require local Supabase.');
	}
	admin = createClient(url, serviceKey, {
		auth: { autoRefreshToken: false, persistSession: false }
	});
	async function makeUser() {
		const email = `picture-${randomUUID()}@example.test`;
		const { data, error } = await admin.auth.admin.createUser({
			email,
			password,
			email_confirm: true,
			user_metadata: { display_name: 'Picture test' }
		});
		if (error || !data.user) throw error ?? new Error('Failed to create test user.');
		ids.push(data.user.id);
		const client = createClient(url, publishableKey, {
			auth: { autoRefreshToken: false, persistSession: false }
		});
		const { error: signInError } = await client.auth.signInWithPassword({ email, password });
		if (signInError) throw signInError;
		return { id: data.user.id, client };
	}
	owner = await makeUser();
	other = await makeUser();
});

afterAll(async () => {
	for (const id of ids) {
		for (const bucket of ['profile-picture-staging', 'profile-pictures']) {
			const { data, error } = await admin.storage.from(bucket).list(id);
			if (error) throw error;
			if (data.length) {
				const result = await admin.storage
					.from(bucket)
					.remove(data.map((object) => `${id}/${object.name}`));
				if (result.error) throw result.error;
			}
		}
		const { error } = await admin.auth.admin.deleteUser(id);
		if (error) throw error;
	}
});

it('restricts staging and final writes to their intended owners and trusted code', async () => {
	const image = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'red' } })
		.png()
		.toBuffer();
	const name = `${owner.id}/${randomUUID()}`;
	const staging = owner.client.storage.from('profile-picture-staging');
	expect((await staging.upload(name, image, { contentType: 'image/png' })).error).toBeNull();
	expect(
		(await staging.upload(name, image, { contentType: 'image/png', upsert: true })).error
	).not.toBeNull();
	expect(
		(await other.client.storage.from('profile-picture-staging').download(name)).error
	).not.toBeNull();
	const anonymous = createClient(url, publishableKey, {
		auth: { autoRefreshToken: false, persistSession: false }
	});
	expect(
		(await anonymous.storage.from('profile-picture-staging').download(name)).error
	).not.toBeNull();
	await other.client.storage.from('profile-picture-staging').remove([name]);
	expect((await staging.download(name)).error).toBeNull();
	expect(
		(
			await other.client.storage
				.from('profile-picture-staging')
				.upload(`${owner.id}/${randomUUID()}`, image, {
					contentType: 'image/png'
				})
		).error
	).not.toBeNull();
	expect(
		(
			await owner.client.storage
				.from('profile-pictures')
				.upload(`${owner.id}/${randomUUID()}.webp`, image, {
					contentType: 'image/webp'
				})
		).error
	).not.toBeNull();
	expect(
		(await owner.client.from('profiles').update({ avatar_path: 'fake' }).eq('id', owner.id)).error
	).not.toBeNull();
});

it('only lets the owner and shared-list collaborators read the current final picture', async () => {
	const image = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'red' } })
		.webp()
		.toBuffer();
	const path = `${owner.id}/${randomUUID()}.webp`;
	expect(
		(
			await admin.storage
				.from('profile-pictures')
				.upload(path, image, { contentType: 'image/webp' })
		).error
	).toBeNull();
	expect(
		(await admin.from('profiles').update({ avatar_path: path }).eq('id', owner.id)).error
	).toBeNull();
	expect((await owner.client.storage.from('profile-pictures').download(path)).error).toBeNull();
	expect((await other.client.storage.from('profile-pictures').download(path)).error).not.toBeNull();
	const anonymous = createClient(url, publishableKey, {
		auth: { autoRefreshToken: false, persistSession: false }
	});
	expect((await anonymous.storage.from('profile-pictures').download(path)).error).not.toBeNull();

	const { data: list, error: listError } = await admin
		.from('lists')
		.insert({ owner_id: owner.id, name: 'Picture access' })
		.select('id')
		.single();
	expect(listError).toBeNull();
	expect(
		(await admin.from('list_members').insert({ list_id: list!.id, user_id: other.id })).error
	).toBeNull();
	expect((await other.client.storage.from('profile-pictures').download(path)).error).toBeNull();
	expect(
		(await admin.from('list_members').delete().eq('list_id', list!.id).eq('user_id', other.id))
			.error
	).toBeNull();
	expect((await other.client.storage.from('profile-pictures').download(path)).error).not.toBeNull();
});
