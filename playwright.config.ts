import { defineConfig } from '@playwright/test';

// TODO add reporters: https://playwright.dev/docs/test-reporters
export default defineConfig({
	webServer: { command: 'npm run build && npm run preview -- --host 127.0.0.1', port: 4173 },
	use: { baseURL: 'http://127.0.0.1:4173' },
	testMatch: '**/*.e2e.{ts,js}',
	reporter: [
		['list'],
		['json', { outputFile: 'test-results.json' }],
		['html', { onlyFailures: true }]
	]
});
