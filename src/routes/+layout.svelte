<script lang="ts">
	import '../app.css';
	import DiagnosticsBanner from '$lib/components/DiagnosticsBanner.svelte';
	import { telemetryStore } from '$lib/state/telemetry.svelte';
	import { themeStore } from '$lib/state/theme.svelte';
	import type { Snippet } from 'svelte';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();

	$effect(() => {
		themeStore.init();
		telemetryStore.init();
	});
</script>

{@render children()}
<DiagnosticsBanner />
