<script lang="ts">
	import { goto } from '$app/navigation';
	import { FAQ_ENTRIES } from '$lib/core/routes';
	import type { MediaMode, RouteSeoConfig } from '$lib/core/types';
	import { queueStore } from '$lib/state/queue.svelte';
	import { settingsStore } from '$lib/state/settings.svelte';
	import { probeWebCodecs } from '$lib/engines/video-webcodecs/webcodecs-probe';
	import CompressionOptions from './CompressionOptions.svelte';
	import DropZone from './DropZone.svelte';
	import FaqAccordion from './FaqAccordion.svelte';
	import FileQueue from './FileQueue.svelte';
	import Footer from './Footer.svelte';
	import Header from './Header.svelte';
	import LocalInfoSection from './LocalInfoSection.svelte';
	import PresetBar from './PresetBar.svelte';
	import SeoHead from './SeoHead.svelte';

	interface Props {
		routeConfig: RouteSeoConfig;
	}

	let { routeConfig }: Props = $props();

	let syncedRoutePath = $state<string | null>(null);

	$effect(() => {
		settingsStore.setMode(routeConfig.defaultMode);
		settingsStore.setTargetBytes(routeConfig.defaultTargetBytes, false, routeConfig.defaultMode);
		syncedRoutePath = routeConfig.path;
	});

	let isCurrentRouteSynced = $derived(syncedRoutePath === routeConfig.path);
	let activeMode = $derived(isCurrentRouteSynced ? settingsStore.mode : routeConfig.defaultMode);
	let activeTargetBytes = $derived(
		isCurrentRouteSynced ? settingsStore.targetBytes : routeConfig.defaultTargetBytes
	);
	let activeIsCustomTarget = $derived(isCurrentRouteSynced ? settingsStore.isCustomTarget : false);
	let visibleItems = $derived(queueStore.items.filter((item) => item.mode === activeMode));
	let displayHeadline = $derived(routeConfig.headline);
	let opusDisabled = $state(true);
	let opusDisabledReason = $state(
		'Checking WebCodecs support… Opus unlocks automatically when available.'
	);

	$effect(() => {
		if (activeMode !== 'video') return;
		let cancelled = false;
		void probeWebCodecs().then((probe) => {
			if (cancelled) return;
			if (probe.available && probe.audioEncodeOpus) {
				opusDisabled = false;
				opusDisabledReason = '';
			} else if (!probe.available) {
				opusDisabled = true;
				opusDisabledReason =
					'WebCodecs is unavailable, using fallback mode (FFmpeg). Opus is disabled here.';
			} else {
				opusDisabled = true;
				opusDisabledReason = 'Opus encoding is not supported by WebCodecs in this browser.';
			}
		});
		return () => {
			cancelled = true;
		};
	});

	function handleSelectMode(nextMode: MediaMode) {
		queueStore.clearNotice();
		const targetPath = nextMode === 'video' ? '/video-compressor' : '/image-compressor';
		goto(targetPath);
	}

	function handleFiles(files: File[]) {
		queueStore.addFiles(files, activeMode);
	}
</script>

<SeoHead
	title={routeConfig.title}
	description={routeConfig.description}
	canonicalPath={routeConfig.path}
	faqItems={FAQ_ENTRIES}
/>

<div class="min-h-screen flex flex-col">
	<Header {activeMode} onSelectMode={handleSelectMode} />

	<main
		class="flex-1 w-full px-gutter-md sm:px-gutter-xl pb-section pt-gutter-md flex flex-col items-center"
	>
		<div class="w-full max-w-[740px] flex flex-col gap-gutter-lg">
			<section class="flex flex-col gap-gutter-xs pt-gutter-xs">
				<h1 class="text-display-lg text-light-on-surface dark:text-dark-on-surface text-balance">
					{displayHeadline}
				</h1>
				<p
					class="font-body text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty max-w-prose"
				>
					{routeConfig.subline}
				</p>
			</section>

			<section aria-label="Target size and options" class="flex flex-col gap-gutter-sm">
				<PresetBar
					mode={activeMode}
					targetBytes={activeTargetBytes}
					isCustom={activeIsCustomTarget}
					onSelect={(bytes, custom) => settingsStore.setTargetBytes(bytes, custom, activeMode)}
				/>

				<CompressionOptions
					mode={activeMode}
					videoOptions={settingsStore.videoOptions}
					imageOptions={settingsStore.imageOptions}
					{opusDisabled}
					{opusDisabledReason}
					onAudioCodecChange={(codec) => settingsStore.setAudioCodec(codec)}
					onResolutionChange={(resolution) => settingsStore.setResolution(resolution)}
					onFpsChange={(fps) => settingsStore.setFps(fps)}
					onImageFormatChange={(format) => settingsStore.setImageFormat(format)}
					onImageMaxSizeChange={(maxSize) => settingsStore.setImageMaxSize(maxSize)}
				/>
			</section>

			<DropZone
				mode={activeMode}
				notice={queueStore.notice}
				onFiles={handleFiles}
				onDismissNotice={() => queueStore.clearNotice()}
			/>

			<FileQueue
				items={visibleItems}
				memoryUsedBytes={queueStore.memoryUsedBytes}
				memoryLimitBytes={queueStore.memoryLimitBytes}
				memoryPaused={queueStore.memoryPaused}
				onChangeTarget={(id, bytes) => queueStore.updateItemTarget(id, bytes)}
				onRetry={(id) => queueStore.retryItem(id)}
				onRemove={(id) => queueStore.removeItem(id)}
				onCancel={(id) => queueStore.cancelItem(id)}
				onClear={() => queueStore.clearForMode(activeMode)}
			/>

			<div
				class="mt-section pt-section border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-section"
			>
				<LocalInfoSection />
				<FaqAccordion items={FAQ_ENTRIES} />
				<Footer />
			</div>
		</div>
	</main>
</div>
