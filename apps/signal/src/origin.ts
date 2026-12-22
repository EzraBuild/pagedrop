/** Checks the browser's Origin header against a comma-separated allowlist ("*" allows all). */
export function originAllowed(origin: string | null, allowlist: string): boolean {
	const allowed = allowlist
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
	if (allowed.includes('*')) return true;
	if (!origin) return false;
	return allowed.includes(origin);
}
