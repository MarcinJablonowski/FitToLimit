<script lang="ts">
	import type { QueueItem } from '$lib/core/types';
	import { downloadBlob } from '$lib/utils/download';
	import { formatBytes } from '$lib/utils/format';
	import FileRow from './FileRow.svelte';

	interface Props {
		items: QueueItem[];
		memoryUsedBytes: number;
		memoryLimitBytes: number;
		memoryPaused: boolean;
		onChangeTarget: (id: string, targetBytes: number) => void;
		onRetry: (id: string) => void;
		onRemove: (id: string) => void;
		onCancel: (id: string) => void;
		onClear: () => void;
	}

	let {
		items,
		memoryUsedBytes,
		memoryLimitBytes,
		memoryPaused,
		onChangeTarget,
		onRetry,
		onRemove,
		onCancel,
		onClear
	}: Props = $props();

	let memoryRatio = $derived(memoryLimitBytes > 0 ? memoryUsedBytes / memoryLimitBytes : 0);
	let memoryLabel = $derived(
		`${formatBytes(memoryUsedBytes)} / ${formatBytes(memoryLimitBytes, 0)}`
	);
	let memoryTextClass = $derived(
		memoryPaused || memoryRatio >= 0.8
			? 'text-light-warning dark:text-dark-warning'
			: 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
	);

	let downloadableItems = $derived(
		items.filter(
			(item) =>
				(item.status === 'done' || item.status === 'already-fits') && item.outputBlob !== null
		)
	);

	function handleDownloadAll() {
		const ready = downloadableItems.filter(
			(item): item is QueueItem & { outputBlob: Blob; outputName: string } =>
				item.outputBlob !== null && item.outputName !== null
		);
		ready.forEach((item, index) => {
			if (index === 0) {
				downloadBlob(item.outputBlob, item.outputName);
			} else {
				setTimeout(() => downloadBlob(item.outputBlob, item.outputName), index * 200);
			}
		});
	}
</script>

<section aria-label="Compression queue" class="flex flex-col gap-gutter-md">
	<div
		class="queue-scroll h-[234px] overflow-y-auto pr-2 border-t border-b border-light-outline-variant dark:border-dark-outline-variant"
	>
		{#if items.length > 0}
			<ul class="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
				{#each items as item (item.id)}
					<FileRow {item} {onChangeTarget} {onRetry} {onRemove} {onCancel} />
				{/each}
			</ul>
		{:else}
			<div class="h-full flex flex-col items-center justify-center text-center gap-1 px-gutter-md">
				<p
					class="font-title text-title-md text-light-on-surface-variant dark:text-dark-on-surface-variant"
				>
					No files in queue
				</p>
				<p
					class="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
				>
					Each file locks its target limit when added.
				</p>
			</div>
		{/if}
	</div>

	{#if memoryPaused}
		<p role="status" class="font-body text-body-sm text-light-warning dark:text-dark-warning">
			Queue memory limit reached ({formatBytes(memoryLimitBytes, 0)}). Download and remove finished
			files to continue.
		</p>
	{/if}

	<div class="flex items-center justify-between gap-gutter-md">
		<button
			type="button"
			disabled={downloadableItems.length === 0}
			onclick={handleDownloadAll}
			class="inline-flex items-center justify-center rounded-full bg-light-primary text-light-on-primary dark:bg-dark-primary dark:text-dark-on-primary px-gutter-lg py-gutter-sm hover:opacity-90 active:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity duration-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary cursor-pointer"
		>
			<span class="font-label text-label-lg">Download all</span>
		</button>

		<div class="flex items-center gap-gutter-md">
			<span class="font-label text-label-sm tabular-nums {memoryTextClass}">
				{memoryLabel}
			</span>
			<button
				type="button"
				disabled={items.length === 0}
				onclick={onClear}
				class="inline-flex items-center justify-center rounded-sm px-gutter-sm py-gutter-xs text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary cursor-pointer"
			>
				<span class="font-label text-label-lg">Clear list</span>
			</button>
		</div>
	</div>
</section>
