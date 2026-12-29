<script lang="ts">
	import type { MediaMode } from '$lib/core/types';

	interface Props {
		activeMode: MediaMode;
		onSelect?: (mode: MediaMode) => void;
	}

	let { activeMode, onSelect }: Props = $props();

	function handleClick(mode: MediaMode) {
		onSelect?.(mode);
	}
</script>

<nav aria-label="Compression modes" class="flex items-center gap-gutter-lg">
	<a
		href="/video-compressor"
		aria-current={activeMode === 'video' ? 'page' : undefined}
		onclick={(e) => {
			if (onSelect) {
				e.preventDefault();
				handleClick('video');
			}
		}}
		class="px-1 py-1 font-label text-label-lg transition-colors duration-state-change border-b {activeMode ===
		'video'
			? 'text-light-on-surface dark:text-dark-on-surface border-light-on-surface dark:border-dark-on-surface'
			: 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface border-transparent'}"
	>
		Video
	</a>
	<a
		href="/image-compressor"
		aria-current={activeMode === 'image' ? 'page' : undefined}
		onclick={(e) => {
			if (onSelect) {
				e.preventDefault();
				handleClick('image');
			}
		}}
		class="px-1 py-1 font-label text-label-lg transition-colors duration-state-change border-b {activeMode ===
		'image'
			? 'text-light-on-surface dark:text-dark-on-surface border-light-on-surface dark:border-dark-on-surface'
			: 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface border-transparent'}"
	>
		Images
	</a>
</nav>
