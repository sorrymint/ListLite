import { page } from 'vitest/browser';
import { expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import MarkdownEditor from './MarkdownEditor.svelte';

it('preserves the description when switching between writing and preview', async () => {
	render(MarkdownEditor);
	const description = page.getByRole('textbox', { name: 'Description', exact: true });
	await description.fill('**Lunch**');
	await expect(page.getByText('9 / 10,000')).toBeVisible();
	await page.getByRole('button', { name: 'Preview' }).click();
	await expect(page.getByText('Lunch', { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Write' }).click();
	await expect(description).toHaveValue('**Lunch**');
});

it('shows an empty preview', async () => {
	render(MarkdownEditor);
	await page.getByRole('button', { name: 'Preview' }).click();
	await expect(page.getByText('Nothing to preview.')).toBeVisible();
});

it('counts and limits Unicode characters without splitting emoji', async () => {
	render(MarkdownEditor);
	const description = page.getByRole('textbox', { name: 'Description', exact: true });
	await description.fill('😀'.repeat(10001));
	await expect(description).toHaveValue('😀'.repeat(10000));
	await expect(page.getByText('10,000 / 10,000')).toBeVisible();
});
