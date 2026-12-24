/**
 * One Durable Object per room. It forwards sealed frames between the PC and
 * the phone and keeps nothing: no storage of messages, only who is connected.
 * Uses the WebSocket Hibernation API so idle rooms cost nothing.
 */
import { DurableObject } from 'cloudflare:workers';
import {
	CloseCode,
	END_FRAME,
	MAX_FRAME_BYTES,
	PEER_ID_BYTES,
	ROOM_LIFETIME_MS,
	type ErrorCode,
	type PeerInfo,
	type ServerNotice,
	isPeerId,
	isRole
} from '@pagedrop/pairing/frames';
import { fromHex, toHex } from '@pagedrop/pairing/bytes';

/** One PC and one phone, plus room for a reconnect overlap and a refused second phone. */
const MAX_SOCKETS = 6;
/** Total bytes a room may forward while awake. Caps abuse of the relay. */
const MAX_ROOM_BYTES = 1_000_000_000;
/** An expired room forgets even that it existed after this. */
const FORGET_AFTER_MS = 24 * 60 * 60 * 1000;
/** Save the byte count this often, not on every frame. */
const SAVE_EVERY_BYTES = 8_000_000;

export class Room extends DurableObject<Env> {
	#forwarded = 0;

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		// Answer keepalives without waking the object.
		ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
		// Kept in storage so letting the room sleep doesn't reset its byte budget.
		this.#forwarded = ctx.storage.kv.get<number>('forwarded') ?? 0;
	}

	override async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		const role = url.searchParams.get('role');
		const id = url.searchParams.get('peer');

		const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
		this.ctx.acceptWebSocket(server);

		if (!isRole(role) || !isPeerId(id)) {
			this.#reject(server, 'bad-request', CloseCode.BadRequest);
			return new Response(null, { status: 101, webSocket: client });
		}
		if (this.ctx.storage.kv.get<boolean>('ended')) {
			this.#reject(server, 'ended', CloseCode.Ended);
			return new Response(null, { status: 101, webSocket: client });
		}
		if (this.ctx.storage.kv.get<boolean>('expired')) {
			this.#reject(server, 'expired', CloseCode.Expired);
			return new Response(null, { status: 101, webSocket: client });
		}
		if (this.#forwarded > MAX_ROOM_BYTES) {
			this.#reject(server, 'room-limit', CloseCode.RoomLimit);
			return new Response(null, { status: 101, webSocket: client });
		}

		// A reconnect with the same peer ID, or a new PC tab, replaces the old socket.
		for (const ws of this.ctx.getWebSockets()) {
			if (ws === server) continue;
			const peer = info(ws);
			if (peer && (peer.id === id || (role === 'host' && peer.role === 'host'))) {
				ws.serializeAttachment({ ...peer, replaced: true });
				safeClose(ws, CloseCode.Replaced, 'replaced');
			}
		}

		const others = this.#live().filter((ws) => ws !== server);
		if (others.length >= MAX_SOCKETS) {
			this.#reject(server, 'room-full', CloseCode.RoomFull);
			return new Response(null, { status: 101, webSocket: client });
		}

		const me: PeerInfo = { id, role };
		server.serializeAttachment(me);
		send(server, {
			t: 'welcome',
			you: id,
			peers: others.map(info).filter((p): p is PeerInfo => p !== null)
		});
		for (const ws of others) send(ws, { t: 'join', peer: me });

		if ((await this.ctx.storage.getAlarm()) === null) {
			await this.ctx.storage.setAlarm(Date.now() + ROOM_LIFETIME_MS);
		}
		return new Response(null, { status: 101, webSocket: client });
	}

	override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
		if (typeof message === 'string') {
			// "ping" is answered automatically. "end" from the PC closes the room for good,
			// so a phone that missed the PC's sealed goodbye still learns the session ended.
			if (message === END_FRAME && info(ws)?.role === 'host') await this.#end();
			return;
		}
		const sender = info(ws);
		if (!sender) return;
		if (message.byteLength <= PEER_ID_BYTES || message.byteLength > MAX_FRAME_BYTES) {
			safeClose(ws, 1009, 'frame size');
			return;
		}
		const before = this.#forwarded;
		this.#forwarded += message.byteLength;
		if (Math.floor(before / SAVE_EVERY_BYTES) !== Math.floor(this.#forwarded / SAVE_EVERY_BYTES)) {
			this.ctx.storage.kv.put('forwarded', this.#forwarded);
		}
		if (this.#forwarded > MAX_ROOM_BYTES) {
			this.ctx.storage.kv.put('forwarded', this.#forwarded);
			for (const s of this.#live()) {
				send(s, { t: 'error', code: 'room-limit' });
				safeClose(s, CloseCode.RoomLimit, 'room limit');
			}
			return;
		}
		const frame = new Uint8Array(message);
		const dest = toHex(frame.subarray(0, PEER_ID_BYTES));
		const target = this.#live().find((s) => info(s)?.id === dest);
		if (!target) {
			send(ws, { t: 'gone', peer: dest });
			return;
		}
		// Rewrite the header so the receiver sees who sent it.
		frame.set(fromHex(sender.id), 0);
		target.send(frame);
	}

	override webSocketClose(ws: WebSocket, _code: number, _reason: string): void {
		this.#left(ws);
		safeClose(ws, 1000, 'bye');
	}

	override webSocketError(ws: WebSocket): void {
		this.#left(ws);
		safeClose(ws, 1011, 'error');
	}

	override async alarm(): Promise<void> {
		if (this.ctx.storage.kv.get<boolean>('expired')) {
			await this.ctx.storage.deleteAll();
			return;
		}
		this.ctx.storage.kv.put('expired', true);
		for (const ws of this.ctx.getWebSockets()) {
			send(ws, { t: 'error', code: 'expired' });
			safeClose(ws, CloseCode.Expired, 'expired');
		}
		await this.ctx.storage.setAlarm(Date.now() + FORGET_AFTER_MS);
	}

	async #end(): Promise<void> {
		this.ctx.storage.kv.put('ended', true);
		// Marked expired too, so the alarm below forgets the room instead of expiring it again.
		this.ctx.storage.kv.put('expired', true);
		for (const ws of this.ctx.getWebSockets()) {
			ws.serializeAttachment(null);
			send(ws, { t: 'error', code: 'ended' });
			safeClose(ws, CloseCode.Ended, 'ended');
		}
		await this.ctx.storage.setAlarm(Date.now() + FORGET_AFTER_MS);
	}

	#left(ws: WebSocket): void {
		const peer = info(ws);
		ws.serializeAttachment(null);
		if (!peer || (peer as Replaced).replaced) return;
		// Only announce a departure if that peer has not already reconnected.
		if (this.#live().some((s) => info(s)?.id === peer.id)) return;
		for (const s of this.#live()) send(s, { t: 'leave', peer: peer.id });
	}

	#live(): WebSocket[] {
		return this.ctx.getWebSockets().filter((ws) => {
			const p = info(ws);
			return p !== null && !(p as Replaced).replaced && ws.readyState === WebSocket.OPEN;
		});
	}

	#reject(ws: WebSocket, code: ErrorCode, closeCode: number): void {
		ws.serializeAttachment(null);
		send(ws, { t: 'error', code });
		safeClose(ws, closeCode, code);
	}
}

type Replaced = PeerInfo & { replaced?: boolean };

function info(ws: WebSocket): PeerInfo | null {
	return (ws.deserializeAttachment() as PeerInfo | null) ?? null;
}

function send(ws: WebSocket, notice: ServerNotice): void {
	try {
		ws.send(JSON.stringify(notice));
	} catch {
		// Socket already closing; the close handler cleans up.
	}
}

function safeClose(ws: WebSocket, code: number, reason: string): void {
	try {
		ws.close(code, reason);
	} catch {
		// Already closed.
	}
}
