<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { renderSVG } from 'uqr';
	import { createSecret, type RoomState } from '@pagedrop/pairing';
	import { formatBytes } from '#lib/format.js';
	import {
		receiveFiles,
		selectedPath,
		startHost,
		type ReceivedFile
	} from '#lib/lab/transfer-lab.js';

	let phoneUrl = $state('');
	let qr = $state('');
	let roomState = $state<RoomState>('idle');
	let peerState = $state('new');
	let path = $state('');
	let errors = $state<string[]>([]);
	let received = $state<ReceivedFile[]>([]);
	let progress = $state('');

	onMount(() => {
		const secret = createSecret();
		phoneUrl = `${location.origin}${resolve('/lab/transfer/phone')}#${secret}`;
		qr = renderSVG(phoneUrl, { border: 2, ecc: 'L' });
		const lab = {
			role: 'pc',
			received: [] as ReceivedFile[],
			path: '',
			phoneUrl,
			ice: [] as string[]
		};
		(window as unknown as { __lab: typeof lab }).__lab = lab;

		let stop = () => {};
		const session = startHost(secret, {
			onRoomState: (s) => (roomState = s),
			onPeerState: (s) => (peerState = s),
			onLink: (link) => (lab.ice = link.log),
			onError: (m) => (errors = [...errors, m]),
			onChannel: (ch, link) => {
				void selectedPath(link.pc).then((p) => (path = lab.path = p));
				stop = receiveFiles(
					ch,
					(f) => {
						received = [...received, f];
						lab.received.push(f);
					},
					(name, got, size) => (progress = `${name}: ${formatBytes(got)} of ${formatBytes(size)}`)
				);
			}
		});
		return () => {
			stop();
			void session.then((s) => s.close());
		};
	});
</script>

<h1>Lab: transfer (PC)</h1>
<p>Scan with the phone, or open the link on another device.</p>
<!-- eslint-disable-next-line svelte/no-at-html-tags -- SVG generated locally by uqr -->
<div style="width: 240px; background: #fff">{@html qr}</div>
<p class="mono" data-testid="phone-url">{phoneUrl}</p>
<p>
	Signaling: <b data-testid="room-state">{roomState}</b> · Direct link: <b>{peerState}</b>
	{#if path}· Path: <b data-testid="path">{path}</b>{/if}
</p>
{#if progress}<p>{progress}</p>{/if}
{#each errors as e, i (i)}<p class="err">{e}</p>{/each}

{#if received.length}
	<table>
		<thead>
			<tr><th>#</th><th>File</th><th>Size</th><th>Receive time</th><th>Checksum</th></tr>
		</thead>
		<tbody>
			{#each received as f, i (f.id)}
				<tr>
					<td>{i + 1}</td><td>{f.name}</td><td>{formatBytes(f.size)}</td>
					<td>{Math.round(f.ms)} ms</td><td>{f.ok ? 'ok' : 'MISMATCH'}</td>
				</tr>
			{/each}
		</tbody>
	</table>
{/if}
