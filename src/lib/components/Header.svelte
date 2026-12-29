<script lang="ts">
	import type { MediaMode } from '$lib/core/types';
	import { themeStore } from '$lib/state/theme.svelte';
	import GitHubIcon from './GitHubIcon.svelte';
	import ModeTabs from './ModeTabs.svelte';

	interface Props {
		activeMode: MediaMode;
		onSelectMode?: (mode: MediaMode) => void;
		showTabs?: boolean;
	}

	let { activeMode, onSelectMode, showTabs = true }: Props = $props();
</script>

<header class="w-full px-gutter-md sm:px-gutter-xl py-gutter-lg">
	<div class="w-full grid grid-cols-[1fr_auto_1fr] items-center">
		<div class="flex items-center">
			<a
				href="/"
				class="inline-flex items-center gap-gutter-sm text-light-on-surface dark:text-dark-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary rounded-sm"
			>
				<svg
					width="18"
					height="18"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
					class="shrink-0"
				>
					<rect
						x="9.6"
						y="9.6"
						width="4.8"
						height="4.8"
						rx="1.2"
						fill="currentColor"
						stroke="none"
					/>
					<path d="M4.5 4.5L8.2 8.2M4.8 8.5H8.5V4.8" />
					<path d="M19.5 19.5L15.8 15.8M19.2 15.5H15.5V19.2" />
				</svg>
				<span class="font-title text-title-md tracking-tight">FitToLimit</span>
			</a>
		</div>

		{#if showTabs}
			<ModeTabs {activeMode} onSelect={onSelectMode} />
		{:else}
			<div></div>
		{/if}

		<div class="flex items-center justify-end gap-gutter-sm">
			<a
				href="https://github.com/MarcinJablonowski/FitToLimit"
				target="_blank"
				rel="noopener noreferrer"
				aria-label="FitToLimit on GitHub"
				title="GitHub"
				class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary"
			>
				<GitHubIcon size={26} />
			</a>
			<button
				type="button"
				role="switch"
				aria-checked={themeStore.current === 'dark'}
				onclick={() => themeStore.toggle()}
				aria-label={themeStore.current === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
				class="relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary cursor-pointer bg-light-outline-variant border-light-outline dark:bg-dark-surface-container-high dark:border-dark-outline"
			>
				<span
					class="pointer-events-none inline-flex h-6 w-6 items-center justify-center rounded-full translate-x-1 bg-light-primary text-light-on-primary dark:translate-x-[26px] dark:bg-dark-primary dark:text-dark-on-primary"
				>
					<svg
						width="13"
						height="13"
						viewBox="0 0 24 24"
						fill="currentColor"
						aria-hidden="true"
						class="hidden dark:block"
					>
						<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
					</svg>
					<svg
						width="14"
						height="14"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2.2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
						class="block dark:hidden"
					>
						<circle cx="12" cy="12" r="4" fill="currentColor" />
						<path
							d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"
						/>
					</svg>
				</span>
			</button>
		</div>
	</div>
</header>
