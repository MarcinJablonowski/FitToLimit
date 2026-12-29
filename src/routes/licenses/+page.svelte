<script lang="ts">
	import Footer from '$lib/components/Footer.svelte';
	import GitHubIcon from '$lib/components/GitHubIcon.svelte';
	import Header from '$lib/components/Header.svelte';
	import SeoHead from '$lib/components/SeoHead.svelte';

	const isGitHubUrl = (url: string) => url.startsWith('https://github.com/');

	const components = [
		{
			name: 'Mediabunny',
			license: 'MPL-2.0',
			description:
				'TypeScript media toolkit powering local WebCodecs reading, conversion, and MP4 muxing.',
			url: 'https://github.com/Vanilagy/mediabunny'
		},
		{
			name: 'FFmpeg',
			license: 'LGPL v2.1+ / GPL v2+',
			description: 'Core media demuxing, muxing, filtering, and audio/video encoding.',
			url: 'https://ffmpeg.org/'
		},
		{
			name: 'x264',
			license: 'GPL v2+',
			description: 'Software H.264 video encoder bundled in the standard FFmpeg WebAssembly build.',
			url: 'https://www.videolan.org/developers/x264.html'
		},
		{
			name: 'ffmpeg.wasm',
			license: 'MIT',
			description:
				'JavaScript wrapper and WebAssembly build pipeline for running FFmpeg in the browser.',
			url: 'https://github.com/ffmpegwasm/ffmpeg.wasm'
		},
		{
			name: 'jSquash',
			license: 'Apache-2.0',
			description: 'Lightweight WebAssembly image codecs for JPEG, PNG, WebP, and resizing.',
			url: 'https://github.com/jamsinclair/jSquash'
		}
	];
</script>

<SeoHead
	title="Open-Source Licenses | FitToLimit"
	description="Open-source software notices, attributions, and source links for FitToLimit."
	canonicalPath="/licenses"
/>

<div class="min-h-screen flex flex-col">
	<Header activeMode="video" showTabs={false} />

	<main
		class="flex-1 w-full px-gutter-md sm:px-gutter-xl pb-section pt-gutter-md flex flex-col items-center"
	>
		<div class="w-full max-w-[740px] flex flex-col gap-gutter-lg">
			<section class="flex flex-col gap-gutter-xs pt-gutter-xs">
				<a
					href="/"
					class="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-state-change w-fit"
				>
					← Back to compressor
				</a>
				<h1 class="text-display-lg text-light-on-surface dark:text-dark-on-surface pt-gutter-xs">
					Open-source licenses
				</h1>
				<p
					class="font-body text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty max-w-prose"
				>
					FitToLimit runs compression locally in your browser using open-source media libraries. The
					FFmpeg fallback engine is isolated and loaded separately on demand when WebCodecs is
					unavailable.
				</p>
			</section>

			<ul
				class="divide-y divide-light-outline-variant dark:divide-dark-outline-variant border-t border-b border-light-outline-variant dark:border-dark-outline-variant"
			>
				{#each components as entry (entry.name)}
					<li class="py-gutter-md flex flex-col gap-gutter-xs">
						<div class="flex items-baseline justify-between gap-gutter-md">
							<h2 class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
								{entry.name}
							</h2>
							<span
								class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0"
							>
								{entry.license}
							</span>
						</div>
						<p
							class="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty"
						>
							{entry.description}
						</p>
						{#if isGitHubUrl(entry.url)}
							<a
								href={entry.url}
								target="_blank"
								rel="noopener noreferrer"
								title={entry.url}
								class="inline-flex items-center gap-2 py-1 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary rounded-sm transition-opacity duration-state-change w-fit"
							>
								<GitHubIcon size={20} />
								<span
									class="underline underline-offset-4 decoration-light-outline dark:decoration-dark-outline"
								>
									GitHub
								</span>
							</a>
						{:else}
							<a
								href={entry.url}
								target="_blank"
								rel="noopener noreferrer"
								class="font-body text-body-sm underline underline-offset-4 decoration-light-outline dark:decoration-dark-outline text-light-on-surface dark:text-dark-on-surface hover:opacity-80 transition-opacity duration-state-change w-fit"
							>
								{entry.url}
							</a>
						{/if}
					</li>
				{/each}
			</ul>

			<section class="flex flex-col gap-gutter-xs">
				<h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
					Source availability
				</h2>
				<p
					class="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty"
				>
					Because the standard FFmpeg WebAssembly build includes libx264 under GPL v2+ and
					Mediabunny is licensed under MPL-2.0, source code and build scripts for those components
					are available from the upstream repositories linked above.
				</p>
			</section>

			<div class="mt-section">
				<Footer />
			</div>
		</div>
	</main>
</div>
