import { randomHex } from '@pagedrop/pairing';

/** "iPhone · Safari", "Android · Chrome", or something generic. No version numbers. */
export function deviceLabel(ua: string = navigator.userAgent): string {
	const os = /iPhone/.test(ua)
		? 'iPhone'
		: /iPad/.test(ua) || (/Macintosh/.test(ua) && 'ontouchend' in globalThis)
			? 'iPad'
			: /Android/.test(ua)
				? 'Android'
				: /Windows/.test(ua)
					? 'Windows'
					: /Mac OS X/.test(ua)
						? 'Mac'
						: /Linux/.test(ua)
							? 'Linux'
							: 'Phone';
	const browser = /EdgA?\//.test(ua)
		? 'Edge'
		: /SamsungBrowser/.test(ua)
			? 'Samsung Internet'
			: /FxiOS|Firefox\//.test(ua)
				? 'Firefox'
				: /CriOS|Chrome\//.test(ua)
					? 'Chrome'
					: /Safari\//.test(ua)
						? 'Safari'
						: 'Browser';
	return `${os} · ${browser}`;
}

/**
 * The phone's ID for one session, kept in localStorage so a reload is
 * recognised as the same phone. Keyed by a short prefix of the secret.
 */
export function deviceIdFor(secret: string): string {
	const key = deviceKey(secret.slice(0, 8));
	try {
		const existing = localStorage.getItem(key);
		if (existing && /^[0-9a-f]{32}$/.test(existing)) return existing;
		const id = randomHex(16);
		localStorage.setItem(key, id);
		return id;
	} catch {
		// Private mode without storage: a reload will count as a new phone.
		return randomHex(16);
	}
}

/** Forgets the phone's ID for a session, by its storage id (the secret's first 8 characters). */
export function forgetDevice(sid: string): void {
	try {
		localStorage.removeItem(deviceKey(sid));
	} catch {
		// Storage blocked: nothing was kept.
	}
}

const deviceKey = (sid: string) => `pagedrop:device:${sid}`;
