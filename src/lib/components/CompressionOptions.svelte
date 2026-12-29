<script lang="ts">
	import type {
		ImageCompressionOptions,
		ImageMaxSize,
		ImageOutputFormat,
		MediaMode,
		VideoAudioCodec,
		VideoCompressionOptions,
		VideoFps,
		VideoResolution
	} from '$lib/core/types';

	interface Props {
		mode: MediaMode;
		videoOptions: VideoCompressionOptions;
		imageOptions: ImageCompressionOptions;
		opusDisabled?: boolean;
		opusDisabledReason?: string;
		onAudioCodecChange: (codec: VideoAudioCodec) => void;
		onResolutionChange: (resolution: VideoResolution) => void;
		onFpsChange: (fps: VideoFps) => void;
		onImageFormatChange: (format: ImageOutputFormat) => void;
		onImageMaxSizeChange: (maxSize: ImageMaxSize) => void;
	}

	let {
		mode,
		videoOptions,
		imageOptions,
		opusDisabled = true,
		opusDisabledReason = 'WebCodecs is unavailable, using fallback mode (FFmpeg). Opus is disabled here.',
		onAudioCodecChange,
		onResolutionChange,
		onFpsChange,
		onImageFormatChange,
		onImageMaxSizeChange
	}: Props = $props();

	const audioItems: { value: VideoAudioCodec; label: string; title: string }[] = [
		{ value: 'aac', label: 'AAC', title: 'Best compatibility across devices' },
		{ value: 'opus', label: 'Opus', title: 'Smaller file size' },
		{ value: 'mute', label: 'Mute', title: 'Remove audio track' }
	];

	const resolutionItems: { value: VideoResolution; label: string }[] = [
		{ value: 'auto', label: 'Auto' },
		{ value: '1080p', label: '1080p' },
		{ value: '720p', label: '720p' },
		{ value: '480p', label: '480p' }
	];

	const fpsItems: { value: VideoFps; label: string }[] = [
		{ value: 'auto', label: 'Auto' },
		{ value: '60', label: '60' },
		{ value: '30', label: '30' }
	];

	const formatItems: { value: ImageOutputFormat; label: string }[] = [
		{ value: 'original', label: 'Original' },
		{ value: 'webp', label: 'WebP' },
		{ value: 'jpg', label: 'JPG' }
	];

	const maxSizeItems: { value: ImageMaxSize; label: string }[] = [
		{ value: 'auto', label: 'Auto' },
		{ value: '2560', label: '2560px' },
		{ value: '1920', label: '1920px' },
		{ value: '1280', label: '1280px' }
	];

	function optionClass(active: boolean): string {
		return active
			? 'px-gutter-sm py-0.5 rounded-sm font-label text-label-sm bg-light-primary text-light-on-primary border border-light-primary dark:bg-dark-surface-container-high dark:text-dark-on-surface dark:border-dark-outline/70 transition-colors duration-state-change cursor-pointer'
			: 'px-gutter-sm py-0.5 rounded-sm font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface border border-transparent transition-colors duration-state-change cursor-pointer';
	}
</script>

{#if mode === 'video'}
	<div class="flex flex-col gap-gutter-xs pt-gutter-xs">
		<div class="flex flex-wrap items-center justify-between gap-gutter-md">
			<div class="flex items-center gap-gutter-sm">
				<span
					class="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant"
				>
					Audio
				</span>
				<div
					class="inline-flex items-center rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-0.5 gap-0.5"
					role="group"
					aria-label="Audio format"
				>
					{#each audioItems as item (item.value)}
						{#if item.value === 'opus' && opusDisabled}
							<span
								role="button"
								tabindex="0"
								aria-disabled="true"
								aria-describedby="opus-disabled-tooltip"
								class="relative inline-flex group cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary rounded-sm"
							>
								<button
									type="button"
									disabled
									tabindex="-1"
									aria-disabled="true"
									class="px-gutter-sm py-0.5 rounded-sm font-label text-label-sm text-light-on-surface-variant/45 dark:text-dark-on-surface-variant/45 border border-transparent pointer-events-none select-none"
								>
									{item.label}
								</button>
								<span
									id="opus-disabled-tooltip"
									role="tooltip"
									class="pointer-events-none absolute left-1/2 bottom-full z-20 mb-2 -translate-x-1/2 w-56 rounded-sm px-2.5 py-1.5 text-center font-body text-xs leading-snug bg-light-primary text-light-on-primary dark:bg-dark-surface-container-high dark:text-dark-on-surface border border-transparent dark:border-dark-outline-variant shadow-sm opacity-0 group-hover:opacity-100 group-focus:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150"
								>
									{opusDisabledReason}
								</span>
							</span>
						{:else}
							<button
								type="button"
								title={item.title}
								onclick={() => onAudioCodecChange(item.value)}
								class={optionClass(videoOptions.audioCodec === item.value)}
							>
								{item.label}
							</button>
						{/if}
					{/each}
				</div>
			</div>

			<div class="flex items-center gap-gutter-sm">
				<span
					class="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant"
				>
					Resolution
				</span>
				<div
					class="inline-flex items-center rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-0.5 gap-0.5"
					role="group"
					aria-label="Max resolution"
				>
					{#each resolutionItems as item (item.value)}
						<button
							type="button"
							onclick={() => onResolutionChange(item.value)}
							class="{optionClass(videoOptions.resolution === item.value)} {item.value !== 'auto'
								? 'tabular-nums'
								: ''}"
						>
							{item.label}
						</button>
					{/each}
				</div>
			</div>

			<div class="flex items-center gap-gutter-sm">
				<span
					class="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant"
				>
					FPS
				</span>
				<div
					class="inline-flex items-center rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-0.5 gap-0.5"
					role="group"
					aria-label="Frame rate"
				>
					{#each fpsItems as item (item.value)}
						<button
							type="button"
							onclick={() => onFpsChange(item.value)}
							class="{optionClass(videoOptions.fps === item.value)} {item.value !== 'auto'
								? 'tabular-nums'
								: ''}"
						>
							{item.label}
						</button>
					{/each}
				</div>
			</div>
		</div>

		<div
			class="flex flex-wrap items-center gap-gutter-md font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant pt-0.5"
		>
			<span class="inline-flex items-center gap-1.5">
				<svg
					class="w-3 h-3 shrink-0"
					viewBox="0 0 16 16"
					fill="none"
					stroke="currentColor"
					stroke-width="1.5"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
				>
					<path d="M13.5 4.5 6.5 11.5 3 8" />
				</svg>
				<span>AAC best compatibility</span>
			</span>
			<span class="inline-flex items-center gap-1.5">
				<svg
					class="w-3 h-3 shrink-0"
					viewBox="0 0 16 16"
					fill="none"
					stroke="currentColor"
					stroke-width="1.5"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
				>
					<path d="M10 2v4h4M6 14v-4H2M14 2l-4 4M2 14l4-4" />
				</svg>
				<span>Opus smaller size</span>
			</span>
		</div>
	</div>
{:else}
	<div class="flex flex-wrap items-center justify-between gap-gutter-md pt-gutter-xs">
		<div class="flex items-center gap-gutter-sm">
			<span
				class="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant"
			>
				Format
			</span>
			<div
				class="inline-flex items-center rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-0.5 gap-0.5"
				role="group"
				aria-label="Output format"
			>
				{#each formatItems as item (item.value)}
					<button
						type="button"
						onclick={() => onImageFormatChange(item.value)}
						class={optionClass(imageOptions.format === item.value)}
					>
						{item.label}
					</button>
				{/each}
			</div>
		</div>

		<div class="flex items-center gap-gutter-sm">
			<span
				class="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant"
			>
				Max size
			</span>
			<div
				class="inline-flex items-center rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-0.5 gap-0.5"
				role="group"
				aria-label="Max image dimension"
			>
				{#each maxSizeItems as item (item.value)}
					<button
						type="button"
						onclick={() => onImageMaxSizeChange(item.value)}
						class="{optionClass(imageOptions.maxSize === item.value)} {item.value !== 'auto'
							? 'tabular-nums'
							: ''}"
					>
						{item.label}
					</button>
				{/each}
			</div>
		</div>
	</div>
{/if}
