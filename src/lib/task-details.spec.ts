import { describe, expect, it } from 'vitest';
import { validateTaskDetails } from './task-details';

const valid = {
	title: '  Test task  ',
	body: '',
	priority: 'medium',
	due_on: null,
	due_at: null,
	lock_token: '30000000-0000-4000-8000-000000000001'
};

describe('task details validation', () => {
	it('trims titles and accepts valid date-only and timed values', () => {
		expect(validateTaskDetails({ ...valid, due_on: '2028-02-29' }).data).toMatchObject({
			title: 'Test task',
			due_on: '2028-02-29'
		});
		expect(
			validateTaskDetails({ ...valid, due_at: '2027-01-04T18:30:00.000Z' }).data
		).toMatchObject({
			due_at: '2027-01-04T18:30:00.000Z'
		});
	});

	it.each([
		{ title: '  ' },
		{ title: 'x'.repeat(501) },
		{ body: 'x'.repeat(10001) },
		{ priority: 'urgent' },
		{ due_on: '2027-02-30' },
		{ due_on: '2027-02-29' },
		{ due_at: '2027-02-30T12:00:00Z' },
		{ due_at: '2027-01-04T25:00:00Z' },
		{ due_at: '2027-01-04T12:00:00' },
		{ due_on: '2027-01-04', due_at: '2027-01-04T18:30:00Z' },
		{ lock_token: 'invalid' }
	])('rejects invalid details: %o', (changes) => {
		expect(validateTaskDetails({ ...valid, ...changes }).error).toBeTruthy();
	});

	it('accepts a description at the database character limit', () => {
		expect(validateTaskDetails({ ...valid, body: 'x'.repeat(10000) }).data).toBeDefined();
		expect(validateTaskDetails({ ...valid, body: '😀'.repeat(10000) }).data).toBeDefined();
		expect(validateTaskDetails({ ...valid, body: '😀'.repeat(10001) }).error).toBeTruthy();
	});
});
