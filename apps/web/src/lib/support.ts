/** What Pagedrop needs from the browser. Returns the missing features, if any. */
export function missingFeatures(): string[] {
	const g = globalThis as Record<string, unknown>;
	const missing: string[] = [];
	if (typeof g.RTCPeerConnection !== 'function') missing.push('WebRTC');
	if (!globalThis.crypto?.subtle) missing.push('Web Crypto (needs HTTPS)');
	if (typeof g.WebSocket !== 'function') missing.push('WebSocket');
	if (typeof g.indexedDB === 'undefined') missing.push('IndexedDB');
	return missing;
}
