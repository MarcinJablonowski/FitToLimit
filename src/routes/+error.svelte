<script lang="ts">
	import { page } from '$app/state';
	import Footer from '$lib/components/Footer.svelte';
	import Header from '$lib/components/Header.svelte';
	import SeoHead from '$lib/components/SeoHead.svelte';

	let status = $derived(page.status);
	let message = $derived(
		status === 404
			? 'This page does not exist or has been moved.'
			: page.error?.message || 'Something went wrong.'
	);
</script>

<SeoHead title="{status} | FitToLimit" description="The requested page could not be found." />

<div class="min-h-screen flex flex-col">
	<Header activeMode="video" showTabs={false} />

	<main
		class="flex-1 w-full px-gutter-md sm:px-gutter-xl pb-section pt-gutter-md flex flex-col items-center justify-center"
	>
		<div class="w-full max-w-[740px] flex flex-col gap-gutter-md">
			<span
				class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums"
			>
				{status}
			</span>
			<h1 class="text-display-lg text-light-on-surface dark:text-dark-on-surface">
				{status === 404 ? 'Page not found.' : 'Unexpected error.'}
			</h1>
			<p
				class="font-body text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-prose"
			>
				{message}
			</p>
			<div class="pt-gutter-xs">
				<a
					href="/"
					class="inline-flex items-center justify-center rounded-full bg-light-primary text-light-on-primary dark:bg-dark-primary dark:text-dark-on-primary px-gutter-lg py-gutter-sm font-label text-label-lg hover:opacity-90 active:opacity-80 transition-opacity duration-state-change"
				>
					Back to compressor
				</a>
			</div>
			<div class="mt-section">
				<Footer />
			</div>
		</div>
	</main>
</div>
