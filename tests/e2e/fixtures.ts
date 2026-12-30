import { randomUUID } from 'node:crypto';
import { test as base, expect, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { loadEnv } from 'vite';

export type TestUser = {
	id: string;
	email: string;
	password: string;
};

type Users = {
	admin: SupabaseClient;
	create: (label?: string) => Promise<TestUser>;
	email: (label?: string) => string;
	signIn: (page: Page, user: TestUser) => Promise<void>;
};

export const test = base.extend<{ users: Users }>({
	users: async ({ browserName }, use) => {
		const env = loadEnv('production', process.cwd(), '');
		const url = env.SUPABASE_URL;
		const key = env.SUPABASE_SERVICE_ROLE_KEY;
		if (!url || !key) {
			throw new Error('E2E tests require SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
		}
		const host = new URL(url).hostname;
		if (host !== '127.0.0.1' && host !== 'localhost' && host !== '[::1]') {
			throw new Error(
				'E2E tests require a local Supabase URL; refusing to modify a remote project.'
			);
		}

		const admin = createClient(url, key, {
			auth: { autoRefreshToken: false, persistSession: false }
		});
		const emails = new Set<string>();
		const email = (label = 'user') => {
			const safeLabel =
				label
					.toLowerCase()
					.replace(/[^a-z0-9]/g, '')
					.slice(0, 20) || 'user';
			const value = `e2e-${browserName}-${safeLabel}-${randomUUID()}@example.test`;
			emails.add(value);
			return value;
		};
		const users: Users = {
			admin,
			email,
			create: async (label = 'user') => {
				const address = email(label);
				const password = `Test-${randomUUID()}-aA1!`;
				const { data, error } = await admin.auth.admin.createUser({
					email: address,
					password,
					email_confirm: true,
					user_metadata: { display_name: label }
				});
				if (error || !data.user) throw error ?? new Error('Test user creation returned no user.');
				return { id: data.user.id, email: address, password };
			},
			signIn: async (page, user) => {
				const baseURL = test.info().project.use.baseURL;
				if (!baseURL) throw new Error('E2E test baseURL must be configured.');
				const response = await page.request.post('/auth?/signIn', {
					headers: { origin: new URL(baseURL).origin, accept: 'text/html' },
					form: { email: user.email, password: user.password },
					maxRedirects: 0
				});
				expect(response.status(), 'Test user sign-in failed').toBe(303);
				await page.goto('/lists');
			}
		};

		await use(users);

		// Only exact, randomly generated addresses registered by this test are eligible for cleanup.
		const matchedIds: string[] = [];
		for (let page = 1; ; page++) {
			const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
			if (error) throw error;
			for (const user of data.users) {
				if (user.email && emails.has(user.email)) matchedIds.push(user.id);
			}
			if (data.users.length < 1000) break;
		}
		for (const id of matchedIds) {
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
	}
});

export { expect };
