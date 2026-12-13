const UNITS = ['B', 'KB', 'MB', 'GB'] as const;

/** Human-readable size, e.g. 3_400_000 -> "3.4 MB". Uses 1000-based units like most OS file views. */
export function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes < 0) return '–';
	let value = bytes;
	let unit = 0;
	while (value >= 1000 && unit < UNITS.length - 1) {
		value /= 1000;
		unit++;
	}
	const digits = unit === 0 || value >= 100 ? 0 : 1;
	return `${value.toFixed(digits)} ${UNITS[unit]}`;
}
