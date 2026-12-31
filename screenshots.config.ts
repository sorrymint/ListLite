import { defineConfig } from '@playwright/test';

// Separate from playwright.config.ts so that test runs never regenerate the screenshots.
export default defineConfig({
	testDir: 'screenshots',
	testMatch: '**/*.shots.ts',
	outputDir: 'test-results/screenshots',
	webServer: { command: 'npm run build && npm run preview -- --host 127.0.0.1', port: 4173 },
	use: {
		baseURL: 'http://127.0.0.1:4173',
		viewport: { width: 390, height: 844 },
		deviceScaleFactor: 2,
		isMobile: true,
		hasTouch: true,
		contextOptions: { reducedMotion: 'reduce' }
	},
	reporter: 'list'
});
