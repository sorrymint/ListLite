export function isLocalSupabase(url: string): boolean {
	const hostname = new URL(url).hostname;
	return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';
}
