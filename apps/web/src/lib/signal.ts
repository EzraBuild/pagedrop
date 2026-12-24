import { PUBLIC_SIGNAL_URL } from '$app/env/public';

/**
 * False when the site was built without a pairing server (`PUBLIC_SIGNAL_URL=off`),
 * e.g. the GitHub Pages copy before the signaling worker is deployed. Phones
 * can't connect then; the app says so instead of blaming the network.
 */
export const pairingAvailable = PUBLIC_SIGNAL_URL !== 'off';
