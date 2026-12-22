<script lang="ts">
	import { onMount } from 'svelte';
	import { isValidSecret, type RoomState } from '@pagedrop/pairing';
	import { formatBytes } from '#lib/format.js';
	import { selectedPath, sendFiles, startGuest, type SentFile } from '#lib/lab/transfer-lab.js';

	let roomState = $state<RoomState>('idle');
	let peerState = $state('new');
	let connectMs = $state<number | null>(null);
	let path = $state('');
	let chunk = $state(0);
	let errors = $state<string[]>([]);
	let sent = $state<SentFile[]>([]);
	let busy = $state(false);
	let progress = $state('');
	let totalMs = $state<number | null>(null);
	let channel = $state<RTCDataChannel | null>(null);

	const lab = {
		role: 'phone',
		connectMs: null as number | null,
		path: '',
		chunk: 0,
		sent: [] as SentFile[],
		totalMs: null as number | null,
		ua: '',
		ice: [] as string[]
	};

	onMount(() => {
		lab.ua = navigator.userAgent;
		(window as unknown as { __lab: typeof lab }).__lab = lab;
		const secret = location.hash.slice(1);
		if (!isValidSecret(secret)) {
			errors = ['This link is missing its code. Scan the QR code again.'];
			return;
		}
		const t0 = performance.now();
		const session = startGuest(secret, {
			onRoomState: (s) => (roomState = s),
			onPeerState: (s) => (peerState = s),
			onLink: (link) => (lab.ice = link.log),
			onError: (m) => (errors = [...errors, m]),
			onChannelClosed: () => (channel = null),
			onChannel: (ch, link) => {
				channel = ch;
				connectMs = lab.connectMs = performance.now() - t0;
				chunk = lab.chunk = link.maxMessageSize;
				void selectedPath(link.pc).then((p) => (path = lab.path = p));
			}
		});
		return () => void session.then((s) => s.close());
	});

	async function onFiles(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const files = [...(input.files ?? [])];
		if (!channel || !files.length) return;
		busy = true;
		const t0 = performance.now();
		try {
			const results = await sendFiles(channel, chunk, files, (i, bytes) => {
				progress = `Photo ${i + 1} of ${files.length}: ${formatBytes(bytes)} of ${formatBytes(files[i]?.size ?? 0)}`;
			});
			sent = results;
			lab.sent = results;
			totalMs = lab.totalMs = performance.now() - t0;
		} catch (err) {
			errors = [...errors, `Send failed: ${String(err)}`];
		} finally {
			busy = false;
			input.value = '';
		}
	}

	const totalBytes = $derived(sent.reduce((n, f) => n + f.size, 0));
</script>

<h1>Lab: transfer (phone)</h1>
<p>
	Signaling: <b data-testid="room-state">{roomState}</b> · Direct link:
	<b data-testid="peer-state">{peerState}</b>
</p>
{#if connectMs !== null}
	<p data-testid="connected">
		Connected in {Math.round(connectMs)} ms · chunk {formatBytes(chunk)}{#if path}
			· path {path}{/if}
	</p>
{/if}
{#each errors as e, i (i)}<p class="err">{e}</p>{/each}

<label>
	Photos to send:
	<input
		type="file"
		accept="image/*"
		multiple
		disabled={!channel || busy}
		onchange={onFiles}
		data-testid="files"
	/>
</label>
{#if busy}<p>{progress}</p>{/if}

{#if sent.length}
	<p data-testid="total">
		{sent.length} photos, {formatBytes(totalBytes)} in {Math.round(totalMs ?? 0)} ms ({(
			totalBytes /
			1e6 /
			((totalMs ?? 1) / 1000)
		).toFixed(1)} MB/s)
	</p>
	<table>
		<thead><tr><th>#</th><th>Size</th><th>Time to confirmed</th><th>Checksum</th></tr></thead>
		<tbody>
			{#each sent as f, i (i)}
				<tr>
					<td>{i + 1}</td><td>{formatBytes(f.size)}</td><td>{Math.round(f.ms)} ms</td>
					<td>{f.ok ? 'ok' : 'MISMATCH'}</td>
				</tr>
			{/each}
		</tbody>
	</table>
{/if}
