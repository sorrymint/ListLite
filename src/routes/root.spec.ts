import { AuthApiError, AuthSessionMissingError } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { load } from './+page.server';

function run(user: { id: string } | null, error: Error | null) {
	const locals = {
		supabase: { auth: { getUser: async () => ({ data: { user }, error }) } }
	};
	return load({ locals } as unknown as Parameters<typeof load>[0]);
}

describe('root page load', () => {
	it('lets a visitor without a session view the page', async () => {
		await expect(run(null, new AuthSessionMissingError())).resolves.toBeUndefined();
	});

	it('redirects a signed-in user to their lists', async () => {
		await expect(run({ id: 'user' }, null)).rejects.toMatchObject({
			status: 303,
			location: '/lists'
		});
	});

	it('reports a verification failure instead of treating it as signed out', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		await expect(run(null, new AuthApiError('Unavailable', 500, undefined))).rejects.toMatchObject({
			status: 503
		});
		vi.restoreAllMocks();
	});
});
