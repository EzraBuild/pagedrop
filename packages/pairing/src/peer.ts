/**
 * One direct WebRTC connection between the PC (host, makes the offer) and the
 * phone (guest, answers). Signaling goes through a caller-supplied `send`,
 * which in practice is the encrypted room.
 */
import { Emitter } from './emitter';
import type { Role } from './frames';

export type SignalMessage =
	| { k: 'offer'; sdp: string }
	| { k: 'answer'; sdp: string }
	| { k: 'ice'; c: RTCIceCandidateInit | null };

export function isSignalMessage(v: unknown): v is SignalMessage {
	if (typeof v !== 'object' || v === null) return false;
	const m = v as Record<string, unknown>;
	if (m.k === 'offer' || m.k === 'answer') return typeof m.sdp === 'string';
	if (m.k === 'ice') return m.c === null || (typeof m.c === 'object' && m.c !== null);
	return false;
}

export interface PeerEvents extends Record<string, unknown> {
	open: RTCDataChannel;
	close: void;
	state: RTCPeerConnectionState;
}

export interface PeerLinkOptions {
	role: Role;
	send: (msg: SignalMessage) => void;
	iceServers?: RTCIceServer[];
	/** 'relay' with no TURN servers gathers nothing: tests use it to make the direct link fail. */
	iceTransportPolicy?: RTCIceTransportPolicy;
}

/** Public STUN only. No TURN: if a direct path can't be found, the app offers the relay. */
export const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
	{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }
];

export const CHANNEL_LABEL = 'pagedrop';

export class PeerLink extends Emitter<PeerEvents> {
	readonly pc: RTCPeerConnection;
	channel: RTCDataChannel | null = null;
	/** Connection diagnostics: candidate kinds and state changes, no addresses. */
	readonly log: string[] = [];
	#opts: PeerLinkOptions;
	#pendingIce: RTCIceCandidateInit[] = [];
	#closed = false;

	constructor(opts: PeerLinkOptions) {
		super();
		this.#opts = opts;
		this.pc = new RTCPeerConnection({
			iceServers: opts.iceServers ?? DEFAULT_ICE_SERVERS,
			...(opts.iceTransportPolicy ? { iceTransportPolicy: opts.iceTransportPolicy } : {})
		});
		this.pc.onicecandidate = (e) => {
			if (e.candidate) this.log.push(`local ${describeCandidate(e.candidate.candidate)}`);
			opts.send({ k: 'ice', c: e.candidate?.toJSON() ?? null });
		};
		this.pc.oniceconnectionstatechange = () => this.log.push(`ice ${this.pc.iceConnectionState}`);
		this.pc.onconnectionstatechange = () => {
			this.emit('state', this.pc.connectionState);
			if (this.pc.connectionState === 'failed' || this.pc.connectionState === 'closed') {
				this.#finish();
			}
		};
		if (opts.role === 'guest') {
			this.pc.ondatachannel = (e) => this.#adopt(e.channel);
		}
	}

	/** Host only: create the data channel and send the offer. */
	async start(): Promise<void> {
		if (this.#opts.role !== 'host') throw new Error('Only the host starts the connection');
		this.#adopt(this.pc.createDataChannel(CHANNEL_LABEL, { ordered: true }));
		const offer = await this.pc.createOffer();
		await this.pc.setLocalDescription(offer);
		this.#opts.send({ k: 'offer', sdp: offer.sdp ?? '' });
	}

	async handle(msg: SignalMessage): Promise<void> {
		if (this.#closed) return;
		switch (msg.k) {
			case 'offer': {
				if (this.#opts.role !== 'guest') return;
				await this.pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
				await this.#flushIce();
				const answer = await this.pc.createAnswer();
				await this.pc.setLocalDescription(answer);
				this.#opts.send({ k: 'answer', sdp: answer.sdp ?? '' });
				break;
			}
			case 'answer':
				if (this.#opts.role !== 'host') return;
				await this.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
				await this.#flushIce();
				break;
			case 'ice':
				if (!msg.c) return;
				this.log.push(`remote ${describeCandidate(msg.c.candidate ?? '')}`);
				if (this.pc.remoteDescription) await this.pc.addIceCandidate(msg.c);
				else this.#pendingIce.push(msg.c);
				break;
		}
	}

	/** Largest message the data channel accepts, capped at 64 KiB. */
	get maxMessageSize(): number {
		const negotiated = this.pc.sctp?.maxMessageSize;
		return Math.min(64 * 1024, negotiated && negotiated > 0 ? negotiated : 16 * 1024);
	}

	close(): void {
		this.channel?.close();
		this.pc.close();
		this.#finish();
	}

	async #flushIce(): Promise<void> {
		const pending = this.#pendingIce;
		this.#pendingIce = [];
		for (const c of pending) await this.pc.addIceCandidate(c);
	}

	#adopt(ch: RTCDataChannel): void {
		ch.binaryType = 'arraybuffer';
		this.channel = ch;
		ch.onopen = () => this.emit('open', ch);
		ch.onclose = () => this.#finish();
	}

	#finish(): void {
		if (this.#closed) return;
		this.#closed = true;
		this.emit('close', undefined);
	}
}

/** "host udp ipv4", "srflx udp ipv4", "host udp mdns": the kind of a candidate, without its address. */
export function describeCandidate(candidate: string): string {
	if (!candidate) return 'end-of-candidates';
	const parts = candidate.split(' ');
	const protocol = parts[2]?.toLowerCase() ?? '?';
	const address = parts[4] ?? '';
	const type = parts[parts.indexOf('typ') + 1] ?? '?';
	const kind = address.endsWith('.local') ? 'mdns' : address.includes(':') ? 'ipv6' : 'ipv4';
	return `${type} ${protocol} ${kind}`;
}
