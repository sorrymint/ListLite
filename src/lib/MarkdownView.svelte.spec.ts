import { expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import MarkdownView from './MarkdownView.svelte';

it('renders formatting and safe links without allowing HTML, unsafe links, or images', () => {
	const { container } = render(MarkdownView, {
		markdown:
			'**bold** [safe](https://example.com) [unsafe](javascript:alert(1)) ![image](https://example.com/pixel) <script>alert(1)</script> <img src=x onerror=alert(1)>'
	});
	expect(container.querySelector('strong')?.textContent).toBe('bold');
	const link = container.querySelector('a');
	expect(link?.getAttribute('href')).toBe('https://example.com');
	expect(link?.getAttribute('target')).toBe('_blank');
	expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
	expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
	expect(container.querySelector('img')).toBeNull();
	expect(container.querySelector('script')).toBeNull();
	expect(container.textContent).toContain('<script>');
});
