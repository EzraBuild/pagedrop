<script lang="ts">
	import { ENHANCE_MODES, type EnhanceMode } from '@pagedrop/scan';

	let {
		value,
		onChange,
		label = 'Scan look'
	}: { value: EnhanceMode; onChange: (m: EnhanceMode) => void; label?: string } = $props();
</script>

<fieldset class="look" data-testid="look-picker">
	<legend class="visually-hidden">{label}</legend>
	{#each ENHANCE_MODES as m (m.mode)}
		<label class:on={value === m.mode}>
			<input
				class="visually-hidden"
				type="radio"
				name="look"
				value={m.mode}
				checked={value === m.mode}
				onchange={() => onChange(m.mode)}
			/>
			{m.label}
		</label>
	{/each}
</fieldset>

<style>
	.look {
		display: inline-flex;
		margin: 0;
		padding: 0;
		border: 1px solid var(--line-strong);
	}
	label {
		padding: 6px 12px;
		font-family: var(--font-mono);
		font-size: 12px;
		color: var(--muted);
		cursor: pointer;
		border-right: 1px solid var(--line);
	}
	label:last-of-type {
		border-right: 0;
	}
	label.on {
		background: var(--fg);
		color: var(--bg);
	}
	label:hover:not(.on) {
		color: var(--fg);
	}
	label:focus-within {
		outline: 2px solid var(--focus);
		outline-offset: -2px;
	}
	@media (max-width: 520px) {
		label {
			padding: 6px 8px;
			font-size: 11px;
		}
	}
</style>
