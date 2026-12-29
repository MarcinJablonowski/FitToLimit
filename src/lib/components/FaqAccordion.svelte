<script lang="ts">
	import type { FaqEntry } from '$lib/core/types';

	interface Props {
		items: FaqEntry[];
	}

	let { items }: Props = $props();

	let openIndex = $state<number | null>(null);

	function toggle(index: number) {
		openIndex = openIndex === index ? null : index;
	}
</script>

<section
	aria-label="Frequently asked questions"
	class="pt-gutter-xl border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-gutter-lg"
>
	<h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
		Questions
	</h2>
	<div
		class="divide-y divide-light-outline-variant dark:divide-dark-outline-variant border-t border-b border-light-outline-variant dark:border-dark-outline-variant"
	>
		{#each items as item, index (item.question)}
			<div>
				<button
					type="button"
					aria-expanded={openIndex === index}
					onclick={() => toggle(index)}
					class="w-full py-gutter-md flex items-center justify-between gap-gutter-lg text-left group cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary"
				>
					<span
						class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface group-hover:opacity-80 transition-opacity duration-state-change"
					>
						{item.question}
					</span>
					<span
						class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0"
						aria-hidden="true"
					>
						{openIndex === index ? '−' : '+'}
					</span>
				</button>
				{#if openIndex === index}
					<div class="pb-gutter-md pr-gutter-xl">
						<p
							class="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty"
						>
							{item.answer}
						</p>
					</div>
				{/if}
			</div>
		{/each}
	</div>
</section>
