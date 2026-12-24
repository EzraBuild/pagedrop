import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	PUBLIC_SIGNAL_URL: {
		public: true,
		static: true,
		description:
			'Signaling server base URL (wss://…), or a same-origin path, or "off" for a build without one (pairing then says it is not set up). Dev and preview proxy /signal to the local worker.',
		schema: (value) => value || '/signal'
	}
});
