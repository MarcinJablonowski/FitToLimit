<script lang="ts">
	import { getPresetsForMode, KB, MAX_TARGET_BYTES, MB, MIN_TARGET_BYTES } from '$lib/core/presets';
	import type { MediaMode } from '$lib/core/types';
	import { formatTargetLabel } from '$lib/utils/format';

	interface Props {
		mode: MediaMode;
		targetBytes: number;
		isCustom: boolean;
		onSelect: (bytes: number, custom: boolean) => void;
	}

	let { mode, targetBytes, isCustom, onSelect }: Props = $props();

	let presets = $derived(getPresetsForMode(mode));
	let customOpen = $state(false);
	let customValue = $state('');
	let customUnit = $state<'MB' | 'KB'>('MB');
	let savedCustom = $state<
		Record<MediaMode, { bytes: number; value: string; unit: 'MB' | 'KB' } | null>
	>({
		video: null,
		image: null
	});
	let appliedFeedback = $state<'idle' | 'applied' | 'clamped-min' | 'clamped-max'>('idle');
	let feedbackTimeout: ReturnType<typeof setTimeout> | null = null;
	let lastMode = $state<MediaMode | null>(null);
	let customRowEl: HTMLDivElement | undefined = $state();
	let presetBarEl: HTMLDivElement | undefined = $state();
	let customInputEl: HTMLInputElement | undefined = $state();
	let skipNextBlurApply = $state(false);

	let customLabel = $derived(
		isCustom
			? `Custom (${formatTargetLabel(targetBytes)})`
			: savedCustom[mode]
				? `Custom (${formatTargetLabel(savedCustom[mode].bytes)})`
				: 'Custom'
	);

	$effect(() => {
		if (!isCustom) {
			customOpen = false;
		}
		if (lastMode !== mode) {
			lastMode = mode;
			const saved = savedCustom[mode];
			if (saved) {
				customValue = saved.value;
				customUnit = saved.unit;
			} else {
				customUnit = mode === 'image' ? 'KB' : 'MB';
			}
		}
	});

	$effect(() => {
		return () => {
			if (feedbackTimeout) {
				clearTimeout(feedbackTimeout);
				feedbackTimeout = null;
			}
		};
	});

	function showFeedback(state: 'applied' | 'clamped-min' | 'clamped-max') {
		appliedFeedback = state;
		if (feedbackTimeout) clearTimeout(feedbackTimeout);
		feedbackTimeout = setTimeout(() => {
			appliedFeedback = 'idle';
			feedbackTimeout = null;
		}, 2400);
	}

	function selectPreset(bytes: number) {
		skipNextBlurApply = true;
		customOpen = false;
		appliedFeedback = 'idle';
		onSelect(bytes, false);
	}

	function openCustom() {
		customOpen = true;
		appliedFeedback = 'idle';
		const saved = savedCustom[mode];
		if (saved) {
			customValue = saved.value;
			customUnit = saved.unit;
			onSelect(saved.bytes, true);
			return;
		}
		const divisor = customUnit === 'MB' ? MB : KB;
		const current = targetBytes / divisor;
		customValue =
			current >= 1 ? String(Math.round(current * 10) / 10) : String(Math.round(targetBytes / KB));
		if (current < 1) customUnit = 'KB';
	}

	function stepCustom(direction: 1 | -1) {
		const step = customUnit === 'MB' ? 1 : 10;
		const current = parseFloat(String(customValue ?? ''));
		const base = Number.isFinite(current) ? current : customUnit === 'MB' ? 1 : 50;
		const minVal = customUnit === 'MB' ? 0.05 : 50;
		const maxVal = customUnit === 'MB' ? MAX_TARGET_BYTES / MB : MAX_TARGET_BYTES / KB;
		const next = Math.min(
			maxVal,
			Math.max(minVal, Math.round((base + direction * step) * 100) / 100)
		);
		customValue = String(next);
		appliedFeedback = 'idle';
	}

	function applyCustom() {
		const parsed = parseFloat(String(customValue ?? ''));
		const multiplier = customUnit === 'MB' ? MB : KB;

		if (!Number.isFinite(parsed) || parsed <= 0) {
			customUnit = 'KB';
			customValue = '50';
			savedCustom[mode] = { bytes: MIN_TARGET_BYTES, value: '50', unit: 'KB' };
			onSelect(MIN_TARGET_BYTES, true);
			showFeedback('clamped-min');
			return;
		}

		const rawBytes = Math.round(parsed * multiplier);
		if (rawBytes < MIN_TARGET_BYTES) {
			customUnit = 'KB';
			customValue = '50';
			savedCustom[mode] = { bytes: MIN_TARGET_BYTES, value: '50', unit: 'KB' };
			onSelect(MIN_TARGET_BYTES, true);
			showFeedback('clamped-min');
			return;
		}

		if (rawBytes > MAX_TARGET_BYTES) {
			customUnit = 'MB';
			customValue = String(MAX_TARGET_BYTES / MB);
			savedCustom[mode] = {
				bytes: MAX_TARGET_BYTES,
				value: customValue,
				unit: 'MB'
			};
			onSelect(MAX_TARGET_BYTES, true);
			showFeedback('clamped-max');
			return;
		}

		const cleanValue = String(Math.round((rawBytes / multiplier) * 100) / 100);
		customValue = cleanValue;
		savedCustom[mode] = { bytes: rawBytes, value: cleanValue, unit: customUnit };
		onSelect(rawBytes, true);
		showFeedback('applied');
	}

	function handleCustomInput() {
		if (appliedFeedback !== 'idle') {
			appliedFeedback = 'idle';
		}
	}

	function handleCustomKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			applyCustom();
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			stepCustom(1);
		} else if (event.key === 'ArrowDown') {
			event.preventDefault();
			stepCustom(-1);
		} else if (event.key === 'Escape') {
			skipNextBlurApply = true;
			customOpen = false;
		}
	}

	function handleCustomBlur(event: FocusEvent) {
		if (skipNextBlurApply) {
			skipNextBlurApply = false;
			return;
		}
		const nextTarget = event.relatedTarget as Node | null;
		if (nextTarget && (customRowEl?.contains(nextTarget) || presetBarEl?.contains(nextTarget))) {
			return;
		}
		if (String(customValue ?? '').trim() === '') {
			return;
		}
		applyCustom();
	}
</script>

<div class="flex flex-col gap-gutter-sm">
	<div
		bind:this={presetBarEl}
		class="grid grid-cols-3 sm:flex w-full items-stretch rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-1 gap-1"
		role="radiogroup"
		aria-label="Target limit for new files"
	>
		{#each presets as preset (preset.id)}
			<button
				type="button"
				role="radio"
				aria-checked={!customOpen && !isCustom && targetBytes === preset.bytes}
				onclick={() => selectPreset(preset.bytes)}
				class="sm:flex-1 px-2 sm:px-gutter-sm py-1.5 rounded-sm font-label text-label-lg tabular-nums whitespace-nowrap transition-colors duration-state-change cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary {!customOpen &&
				!isCustom &&
				targetBytes === preset.bytes
					? 'bg-light-primary text-light-on-primary border border-light-primary dark:bg-dark-surface-container-high dark:text-dark-on-surface dark:border-dark-outline/70'
					: 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface border border-transparent'}"
			>
				{preset.label}
			</button>
		{/each}

		<button
			type="button"
			role="radio"
			aria-checked={customOpen || isCustom}
			onmousedown={() => {
				if (document.activeElement === customInputEl) {
					skipNextBlurApply = true;
				}
			}}
			onclick={openCustom}
			class="sm:flex-1 px-2 sm:px-gutter-sm py-1.5 rounded-sm font-label text-label-lg tabular-nums whitespace-nowrap transition-colors duration-state-change cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary {customOpen ||
			isCustom
				? 'bg-light-primary text-light-on-primary border border-light-primary dark:bg-dark-surface-container-high dark:text-dark-on-surface dark:border-dark-outline/70'
				: 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface border border-transparent'}"
		>
			{customLabel}
		</button>
	</div>

	{#if customOpen}
		<div bind:this={customRowEl} class="flex flex-wrap items-center justify-end gap-gutter-sm pt-1">
			<label
				for="custom-limit-input"
				class="font-label text-label-lg text-light-on-surface-variant dark:text-dark-on-surface-variant mr-1"
			>
				Target for new files
			</label>

			<div
				class="inline-flex items-stretch h-10 rounded-md overflow-hidden bg-light-surface dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant focus-within:border-light-primary dark:focus-within:border-dark-primary transition-colors duration-state-change"
			>
				<input
					bind:this={customInputEl}
					id="custom-limit-input"
					type="number"
					inputmode="decimal"
					step="any"
					bind:value={customValue}
					oninput={handleCustomInput}
					onblur={handleCustomBlur}
					onkeydown={handleCustomKeydown}
					placeholder="e.g. 50"
					class="no-spinner w-24 px-3 font-body text-body-md tabular-nums bg-transparent text-light-on-surface dark:text-dark-on-surface focus:outline-none"
				/>
				<div
					class="flex flex-col w-8 border-l border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-high/50"
				>
					<button
						type="button"
						onclick={() => stepCustom(1)}
						aria-label="Increase target limit"
						class="flex-1 flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high border-b border-light-outline-variant dark:border-dark-outline-variant transition-colors duration-state-change cursor-pointer"
					>
						<svg
							viewBox="0 0 12 12"
							class="w-3 h-3"
							fill="none"
							stroke="currentColor"
							stroke-width="1.8"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="M3 7.5 6 4.5 9 7.5" />
						</svg>
					</button>
					<button
						type="button"
						onclick={() => stepCustom(-1)}
						aria-label="Decrease target limit"
						class="flex-1 flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change cursor-pointer"
					>
						<svg
							viewBox="0 0 12 12"
							class="w-3 h-3"
							fill="none"
							stroke="currentColor"
							stroke-width="1.8"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="M3 4.5 6 7.5 9 4.5" />
						</svg>
					</button>
				</div>
			</div>

			<div class="relative inline-flex items-center h-10">
				<select
					bind:value={customUnit}
					onchange={handleCustomInput}
					aria-label="Size unit"
					class="appearance-none h-full pl-3 pr-8 rounded-md font-label text-label-lg bg-light-surface dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary transition-colors duration-state-change cursor-pointer"
				>
					<option value="MB">MB</option>
					<option value="KB">KB</option>
				</select>
				<svg
					viewBox="0 0 12 12"
					class="pointer-events-none w-3.5 h-3.5 absolute right-2.5 text-light-on-surface-variant dark:text-dark-on-surface-variant"
					fill="none"
					stroke="currentColor"
					stroke-width="1.7"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
				>
					<path d="M3 4.5 6 7.5 9 4.5" />
				</svg>
			</div>

			<button
				type="button"
				onclick={applyCustom}
				class="inline-flex items-center justify-center gap-1.5 h-10 px-4 min-w-[92px] rounded-md font-label text-label-lg bg-light-primary text-light-on-primary dark:bg-dark-primary dark:text-dark-on-primary hover:opacity-90 active:opacity-80 transition-opacity duration-state-change cursor-pointer"
			>
				{#if appliedFeedback !== 'idle'}
					<svg
						viewBox="0 0 14 14"
						class="w-3.5 h-3.5"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path d="M2.5 7.5 5.5 10.5 11.5 3.5" />
					</svg>
					<span>Applied</span>
				{:else}
					<span>Apply</span>
				{/if}
			</button>

			{#if appliedFeedback === 'clamped-min' || appliedFeedback === 'clamped-max'}
				<p
					role="status"
					class="w-full text-right font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
				>
					{appliedFeedback === 'clamped-min'
						? 'Minimum limit is 50 KB (adjusted automatically).'
						: 'Maximum limit is 500 MB (adjusted automatically).'}
				</p>
			{/if}
		</div>
	{/if}
</div>
