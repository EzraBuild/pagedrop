import { originAllowed } from './origin';
export { Room } from './room';

const ROOM_PATH = /^\/v1\/rooms\/([0-9a-f]{32})$/;

export default {
	fetch(request, env): Response | Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname === '/health') return new Response('ok');

		const match = ROOM_PATH.exec(url.pathname);
		if (!match?.[1]) return new Response('Not found', { status: 404 });
		if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
			return new Response('Expected a WebSocket upgrade', { status: 426 });
		}
		if (!originAllowed(request.headers.get('Origin'), env.ALLOWED_ORIGINS)) {
			return new Response('Origin not allowed', { status: 403 });
		}
		return env.ROOMS.getByName(match[1]).fetch(request);
	}
} satisfies ExportedHandler<Env>;
