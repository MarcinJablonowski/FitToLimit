<script lang="ts">
	import { getAcceptForMode } from '$lib/core/dispatcher';
	import type { MediaMode } from '$lib/core/types';

	interface Props {
		mode: MediaMode;
		notice: string | null;
		onFiles: (files: File[]) => void;
		onDismissNotice: () => void;
	}

	let { mode, notice, onFiles, onDismissNotice }: Props = $props();

	let isDragging = $state(false);
	let inputEl: HTMLInputElement | undefined = $state();

	let accept = $derived(getAcceptForMode(mode));
	let promptText = $derived(mode === 'video' ? 'Drop videos here, or ' : 'Drop images here, or ');
	let formatsText = $derived(
		mode === 'video' ? 'MP4, MOV, MKV, WebM, GIF only' : 'JPG, PNG, WebP, AVIF only'
	);

	function handleDragOver(event: DragEvent) {
		event.preventDefault();
		isDragging = true;
	}

	function handleDragLeave(event: DragEvent) {
		event.preventDefault();
		isDragging = false;
	}

	function handleDrop(event: DragEvent) {
		event.preventDefault();
		isDragging = false;
		const files = event.dataTransfer?.files;
		if (files && files.length > 0) {
			onFiles(Array.from(files));
		}
	}

	function handleInputChange(event: Event) {
		const target = event.currentTarget as HTMLInputElement;
		if (target.files && target.files.length > 0) {
			onFiles(Array.from(target.files));
			target.value = '';
		}
	}

	function triggerBrowse() {
		inputEl?.click();
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			triggerBrowse();
		}
	}
</script>

<section aria-label="Upload files" class="flex flex-col gap-gutter-sm">
	<input
		bind:this={inputEl}
		type="file"
		multiple
		{accept}
		onchange={handleInputChange}
		class="hidden"
		aria-hidden="true"
	/>

	<div
		role="button"
		tabindex="0"
		onclick={triggerBrowse}
		onkeydown={handleKeydown}
		ondragover={handleDragOver}
		ondragleave={handleDragLeave}
		ondrop={handleDrop}
		class="w-full min-h-[168px] rounded-md border transition-colors duration-state-change px-gutter-xl py-12 flex flex-col items-center justify-center text-center gap-gutter-xs cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary {isDragging
			? 'border-light-primary dark:border-dark-primary bg-light-surface-container dark:bg-dark-surface-container'
			: 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low hover:bg-light-surface-container dark:hover:bg-dark-surface-container'}"
	>
		<p class="font-body text-body-lg text-light-on-surface dark:text-dark-on-surface">
			<span>{promptText}</span><span
				class="font-label text-label-lg underline underline-offset-4 decoration-light-outline dark:decoration-dark-outline"
			>
				browse
			</span>
		</p>
		<p
			class="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
		>
			{formatsText}
		</p>
	</div>

	{#if notice}
		<div
			role="status"
			class="flex items-center justify-between gap-gutter-md px-gutter-md py-gutter-sm rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low"
		>
			<p class="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">{notice}</p>
			<button
				type="button"
				onclick={onDismissNotice}
				aria-label="Dismiss notice"
				class="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
			>
				Dismiss
			</button>
		</div>
	{/if}
</section>
