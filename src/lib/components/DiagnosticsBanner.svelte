<script lang="ts">
	import { telemetryStore } from '$lib/state/telemetry.svelte';
</script>

{#if telemetryStore.configured && telemetryStore.initialized && telemetryStore.consent === null}
	<aside
		aria-label="Diagnostics consent"
		class="fixed bottom-6 left-4 right-4 z-50 mx-auto max-w-2xl rounded-2xl border border-light-outline dark:border-dark-outline bg-light-surface-container-high dark:bg-dark-surface-container-high p-5 sm:p-6 shadow-2xl ring-1 ring-black/10 dark:ring-white/15 flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-6"
	>
		<div class="space-y-1">
			<p class="font-title text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
				Help improve compression reliability
			</p>
			<p
				class="font-body text-sm leading-relaxed text-light-on-surface/80 dark:text-dark-on-surface/80"
			>
				Share anonymous diagnostics when you compress? Includes engine, codec, browser, OS, GPU, and
				input/target/output sizes. No files or IP.
			</p>
		</div>
		<div class="flex items-center gap-2.5 shrink-0">
			<button
				type="button"
				onclick={() => telemetryStore.deny()}
				class="px-4 py-2 rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-container font-body text-sm font-medium text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface transition-colors duration-state-change cursor-pointer"
			>
				No thanks
			</button>
			<button
				type="button"
				onclick={() => telemetryStore.allow()}
				class="px-4 py-2 rounded-lg border border-light-primary dark:border-dark-primary bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-body text-sm font-medium hover:opacity-90 transition-opacity duration-state-change cursor-pointer"
			>
				Allow
			</button>
		</div>
	</aside>
{/if}
