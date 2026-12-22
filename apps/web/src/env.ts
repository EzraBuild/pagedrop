import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	PUBLIC_SIGNAL_URL: {
		public: true,
		static: true,
		description:
			'Signaling server base URL (wss://…), or a same-origin path. Dev and preview proxy /signal to the local worker.',
		schema: (value) => value || '/signal'
	}
});
