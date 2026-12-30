import { page } from 'vitest/browser';
import { expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import DueDateFields from './DueDateFields.svelte';

it('enables time only with a date and clears both fields', async () => {
	render(DueDateFields);
	const date = page.getByLabelText('Due date');
	const time = page.getByLabelText('Time (optional)');
	await expect(time).toBeDisabled();
	await date.fill('2027-01-04');
	await expect(time).toBeEnabled();
	await time.fill('12:30');
	await page.getByRole('button', { name: 'Clear' }).click();
	await expect(date).toHaveValue('');
	await expect(time).toHaveValue('');
	await expect(time).toBeDisabled();
});
