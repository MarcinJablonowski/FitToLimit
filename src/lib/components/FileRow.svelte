<script lang="ts">
	import { getPresetsForMode } from '$lib/core/presets';
	import { MIN_RETRY_VIDEO_BITRATE_BPS } from '$lib/core/size-budget';
	import type { QueueItem } from '$lib/core/types';
	import { downloadBlob } from '$lib/utils/download';
	import { formatBytes, formatDuration, formatOverLimitBytes } from '$lib/utils/format';

	interface Props {
		item: QueueItem;
		onChangeTarget: (id: string, targetBytes: number) => void;
		onRetry: (id: string) => void;
		onRemove: (id: string) => void;
		onCancel: (id: string) => void;
	}

	let { item, onChangeTarget, onRetry, onRemove, onCancel }: Props = $props();

	let presets = $derived(getPresetsForMode(item.mode));
	let isActive = $derived(
		item.status === 'preparing' || item.status === 'compressing' || item.status === 'loading-engine'
	);
	let isIndeterminate = $derived(
		item.status === 'preparing' ||
			(item.status === 'loading-engine' && item.progress < 5) ||
			(item.status === 'compressing' && item.progress <= 1)
	);
	let isOverLimit = $derived(
		item.status === 'done' && item.outputBytes !== null && item.outputBytes > item.targetBytes
	);
	let canDownload = $derived(
		(item.status === 'done' || item.status === 'already-fits') && item.outputBlob !== null
	);
	let isTargetTooSmall = $derived(
		item.mode === 'video' &&
			item.minFeasibleBytes !== null &&
			item.targetBytes < item.minFeasibleBytes &&
			((item.status === 'done' && isOverLimit) || isActive || item.status === 'cancelled')
	);
	let canRetry = $derived(
		item.mode === 'video' &&
			item.status === 'done' &&
			isOverLimit &&
			!isTargetTooSmall &&
			item.outputBlob !== null &&
			item.lastVideoBitrateBps !== null &&
			item.lastVideoBitrateBps > MIN_RETRY_VIDEO_BITRATE_BPS
	);
	let hitMinBitrate = $derived(
		item.mode === 'video' &&
			item.status === 'done' &&
			isOverLimit &&
			!isTargetTooSmall &&
			item.lastVideoBitrateBps !== null &&
			item.lastVideoBitrateBps <= MIN_RETRY_VIDEO_BITRATE_BPS
	);

	let statusLine = $derived.by(() => {
		if (item.status === 'preparing') {
			return 'Reading file…';
		}
		if (item.status === 'loading-engine') {
			return 'Loading encoder (one-time)';
		}
		if (item.status === 'compressing') {
			const eta = item.etaSeconds !== null ? ` · ${formatDuration(item.etaSeconds)} left` : '';
			if (isTargetTooSmall && item.minFeasibleBytes !== null) {
				return `Too long for ${item.targetLabel} (min ~${formatBytes(item.minFeasibleBytes)}). Cancel to raise limit${eta}`;
			}
			const label = item.isRetrying
				? 'Compressing again to fit under the limit'
				: 'Compressing locally';
			return `${label}${eta}`;
		}
		if (item.status === 'already-fits') {
			return 'Already fits';
		}
		if (item.status === 'done' && item.outputBytes !== null) {
			if (isOverLimit) {
				const sizeText = formatOverLimitBytes(item.outputBytes, item.targetBytes);
				if (isTargetTooSmall && item.minFeasibleBytes !== null) {
					return `Ready · ${sizeText} · Too long for ${item.targetLabel} (min ~${formatBytes(item.minFeasibleBytes)}). Download as-is or raise limit`;
				}
				if (item.retryErrorMessage) {
					return `Ready · ${sizeText} · Over target: ${item.retryErrorMessage}`;
				}
				if (hitMinBitrate) {
					return `Ready · ${sizeText} · Minimum bitrate reached. Download as-is or pick a higher limit`;
				}
				return `Ready · ${sizeText} · Over target. Download as-is or compress again`;
			}
			return `Ready · ${formatBytes(item.outputBytes)}`;
		}
		if (item.status === 'cancelled') {
			if (isTargetTooSmall && item.minFeasibleBytes !== null) {
				return `Cancelled · Too long for ${item.targetLabel} (min ~${formatBytes(item.minFeasibleBytes)}). Raise limit`;
			}
			return 'Cancelled';
		}
		if (item.status === 'error') {
			return item.errorMessage ?? 'Could not compress file';
		}
		if (item.isRetrying) {
			return 'Waiting for second pass';
		}
		return 'Waiting';
	});

	let isRetrying = $derived(
		(item.status === 'compressing' || item.status === 'waiting') && item.isRetrying
	);

	let statusClass = $derived(
		item.status === 'error'
			? 'text-error'
			: isOverLimit || isRetrying || isTargetTooSmall
				? 'text-light-warning dark:text-dark-warning'
				: ''
	);

	function handleSelectChange(event: Event) {
		const select = event.currentTarget as HTMLSelectElement;
		const bytes = Number(select.value);
		if (Number.isFinite(bytes) && bytes > 0) {
			onChangeTarget(item.id, bytes);
		}
	}

	function handleDownload() {
		if (item.outputBlob && item.outputName) {
			downloadBlob(item.outputBlob, item.outputName);
		}
	}
</script>

<li class="py-gutter-md flex flex-col gap-gutter-xs">
	<div
		class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-gutter-sm sm:gap-gutter-md"
	>
		<div class="min-w-0 flex-1 flex flex-col gap-0.5">
			<p class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
				{item.name}
			</p>
			<p
				class="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums"
			>
				<span>{formatBytes(item.sourceBytes)} → {item.targetLabel}</span>
				<span aria-hidden="true"> · </span>
				<span class={statusClass}>{statusLine}</span>
			</p>
		</div>

		<div class="flex flex-wrap items-center gap-gutter-sm shrink-0">
			{#if !isActive && !item.isRetrying}
				<select
					aria-label="Target limit for {item.name}"
					value={item.targetBytes}
					onchange={handleSelectChange}
					class="px-2 py-1 rounded-sm font-label text-label-sm tabular-nums bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-outline dark:focus:border-dark-outline cursor-pointer"
				>
					{#each presets as preset (preset.id)}
						<option value={preset.bytes}>{preset.label}</option>
					{/each}
					{#if !presets.some((preset) => preset.bytes === item.targetBytes)}
						<option value={item.targetBytes}>{item.targetLabel}</option>
					{/if}
				</select>
			{/if}

			{#if canRetry}
				<button
					type="button"
					onclick={() => onRetry(item.id)}
					class="px-2.5 py-1 rounded-sm font-label text-label-sm border border-light-warning dark:border-dark-warning text-light-warning dark:text-dark-warning hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors duration-state-change cursor-pointer"
				>
					Compress again
				</button>
			{/if}

			{#if canDownload}
				<button
					type="button"
					onclick={handleDownload}
					class="px-2.5 py-1 rounded-sm font-label text-label-sm border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors duration-state-change cursor-pointer"
				>
					Download
				</button>
			{/if}

			{#if isActive || item.isRetrying}
				<button
					type="button"
					onclick={() => onCancel(item.id)}
					class="px-2 py-1 rounded-sm font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-state-change cursor-pointer"
				>
					Cancel
				</button>
			{:else}
				<button
					type="button"
					onclick={() => onRemove(item.id)}
					aria-label="Remove {item.name}"
					class="px-2 py-1 rounded-sm font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-state-change cursor-pointer"
				>
					Remove
				</button>
			{/if}
		</div>
	</div>

	{#if isActive}
		<div
			class="w-full h-0.5 bg-light-outline-variant dark:bg-dark-outline-variant overflow-hidden relative"
		>
			{#if isIndeterminate}
				<div
					class="h-full w-1/3 rounded-full progress-indeterminate {isRetrying || isTargetTooSmall
						? 'bg-light-warning dark:bg-dark-warning'
						: 'bg-light-primary dark:bg-dark-primary'}"
				></div>
			{:else}
				<div
					class="h-full transition-all duration-150 {isRetrying || isTargetTooSmall
						? 'bg-light-warning dark:bg-dark-warning'
						: 'bg-light-primary dark:bg-dark-primary'}"
					style="width: {Math.max(4, Math.min(100, item.progress))}%"
				></div>
			{/if}
		</div>
	{/if}
</li>
