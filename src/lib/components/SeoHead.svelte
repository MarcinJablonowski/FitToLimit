<script lang="ts">
	import { SITE_URL } from '$lib/core/routes';
	import type { FaqEntry } from '$lib/core/types';

	interface Props {
		title: string;
		description: string;
		canonicalPath?: string;
		faqItems?: FaqEntry[];
	}

	let { title, description, canonicalPath = '', faqItems = [] }: Props = $props();

	let canonicalUrl = $derived(canonicalPath ? `${SITE_URL}${canonicalPath}` : '');
	let ogImageUrl = `${SITE_URL}/og-image.png`;

	let appJsonLd = $derived(
		canonicalUrl
			? JSON.stringify({
					'@context': 'https://schema.org',
					'@type': 'WebApplication',
					name: 'FitToLimit',
					url: canonicalUrl,
					description,
					applicationCategory: 'MultimediaApplication',
					operatingSystem: 'Any',
					offers: {
						'@type': 'Offer',
						price: '0',
						priceCurrency: 'USD'
					}
				}).replace(/</g, '\\u003c')
			: ''
	);

	let faqJsonLd = $derived(
		faqItems.length > 0
			? JSON.stringify({
					'@context': 'https://schema.org',
					'@type': 'FAQPage',
					mainEntity: faqItems.map((item) => ({
						'@type': 'Question',
						name: item.question,
						acceptedAnswer: {
							'@type': 'Answer',
							text: item.answer
						}
					}))
				}).replace(/</g, '\\u003c')
			: ''
	);
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={description} />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={description} />
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="FitToLimit" />
	<meta property="og:image" content={ogImageUrl} />
	<meta property="og:image:type" content="image/png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta
		property="og:image:alt"
		content="FitToLimit: compress videos and images to an exact size limit locally in your browser"
	/>
	{#if canonicalUrl}
		<link rel="canonical" href={canonicalUrl} />
		<meta property="og:url" content={canonicalUrl} />
	{/if}
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={title} />
	<meta name="twitter:description" content={description} />
	<meta name="twitter:image" content={ogImageUrl} />
	{#if appJsonLd}
		{@html `<script type="application/ld+json">${appJsonLd}</${'script'}>`}
	{/if}
	{#if faqJsonLd}
		{@html `<script type="application/ld+json">${faqJsonLd}</${'script'}>`}
	{/if}
</svelte:head>
