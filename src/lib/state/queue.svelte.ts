import { detectFileMode } from '$lib/core/dispatcher';
import { MAX_QUEUE_MEMORY_BYTES } from '$lib/core/presets';
import { computeRetryBitrateBps, MIN_RETRY_VIDEO_BITRATE_BPS } from '$lib/core/size-budget';
import type { MediaMode, QueueItem } from '$lib/core/types';
import type { CompressionEngine } from '$lib/engines/engine.interface';
import { formatTargetLabel } from '$lib/utils/format';
import { settingsStore } from './settings.svelte';
import { telemetryStore, type TelemetryEngine } from './telemetry.svelte';

function resolveTelemetryEngine(
	mode: MediaMode,
	backend?: 'webcodecs' | 'ffmpeg' | null
): TelemetryEngine {
	if (mode === 'image') return 'jsquash';
	return backend === 'ffmpeg' ? 'ffmpeg' : 'webcodecs';
}

function resolveCodec(item: QueueItem, outputName?: string | null): string {
	const name = (outputName ?? item.name).toLowerCase();
	if (item.mode === 'video') {
		return name.endsWith('.gif') || item.file.type === 'image/gif' ? 'gif' : 'h264';
	}
	const dot = name.lastIndexOf('.');
	if (dot >= 0 && dot < name.length - 1) {
		const ext = name.slice(dot + 1);
		return ext === 'jpeg' ? 'jpg' : ext;
	}
	return 'unknown';
}

interface PendingRetrySnapshot {
	bitrateBps: number;
	previous: {
		blob: Blob;
		bytes: number;
		name: string;
		lastVideoBitrateBps: number | null;
		effectiveTargetBytes: number | null;
		minFeasibleBytes: number | null;
		lastBackend: 'webcodecs' | 'ffmpeg' | null;
	};
}

function createQueueStore() {
	let items = $state<QueueItem[]>([]);
	let notice = $state<string | null>(null);
	let memoryPaused = $state(false);
	let noticeTimeout: ReturnType<typeof setTimeout> | null = null;

	let imageEngine: CompressionEngine | null = null;
	let videoEngine: CompressionEngine | null = null;
	let activeItemId: string | null = null;
	let activeEngine: CompressionEngine | null = null;
	let isProcessing = false;
	const pendingRetries = new Map<string, PendingRetrySnapshot>();

	async function getEngine(mode: MediaMode): Promise<CompressionEngine> {
		if (mode === 'image') {
			if (!imageEngine) {
				const { JsquashImageEngine } = await import('$lib/engines/image-jsquash/image.engine');
				imageEngine = new JsquashImageEngine();
			}
			return imageEngine;
		}
		if (!videoEngine) {
			const { HybridVideoEngine } = await import('$lib/engines/video/hybrid-video.engine');
			videoEngine = new HybridVideoEngine();
		}
		return videoEngine;
	}

	function showNotice(message: string): void {
		notice = message;
		if (noticeTimeout) clearTimeout(noticeTimeout);
		noticeTimeout = setTimeout(() => {
			notice = null;
			noticeTimeout = null;
		}, 5000);
	}

	function clearNotice(): void {
		notice = null;
		if (noticeTimeout) {
			clearTimeout(noticeTimeout);
			noticeTimeout = null;
		}
	}

	function getMemoryUsedBytes(): number {
		let total = 0;
		for (const item of items) {
			if ((item.status === 'done' || item.isRetrying) && item.outputBytes !== null) {
				total += item.outputBytes;
			}
		}
		return total;
	}

	function resumeIfSpaceAvailable(): void {
		if (getMemoryUsedBytes() < MAX_QUEUE_MEMORY_BYTES) {
			memoryPaused = false;
			if (items.some((entry) => entry.status === 'waiting')) {
				void processNext();
			}
		}
	}

	function createId(): string {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
			return crypto.randomUUID();
		}
		return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
	}

	function isAbortError(error: unknown): boolean {
		return error instanceof DOMException && error.name === 'AbortError';
	}

	async function processNext(): Promise<void> {
		if (isProcessing) return;

		const next = items.find((entry) => entry.status === 'waiting');
		if (!next) {
			if (getMemoryUsedBytes() < MAX_QUEUE_MEMORY_BYTES) {
				memoryPaused = false;
			}
			return;
		}

		const pendingRetry = pendingRetries.get(next.id) ?? null;

		if (!pendingRetry && getMemoryUsedBytes() >= MAX_QUEUE_MEMORY_BYTES) {
			memoryPaused = true;
			return;
		}
		if (!pendingRetry) {
			memoryPaused = false;
		}

		isProcessing = true;
		activeItemId = next.id;

		next.status = 'preparing';
		next.progress = 0;
		next.etaSeconds = null;
		next.errorMessage = null;
		next.retryErrorMessage = null;
		next.isRetrying = pendingRetry !== null;

		const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
		const passNumber = pendingRetry ? 2 : 1;

		try {
			const engine = await getEngine(next.mode);
			const current = items.find((entry) => entry.id === next.id);
			if (!current || current.status === 'cancelled') {
				throw new DOMException('Compression cancelled.', 'AbortError');
			}
			activeEngine = engine;
			const result = await engine.compress({
				file: next.file,
				targetBytes: next.targetBytes,
				videoOptions: next.videoOptions ?? undefined,
				imageOptions: next.imageOptions ?? undefined,
				retryVideoBitrateBps: pendingRetry?.bitrateBps,
				preferSoftware: pendingRetry !== null,
				onProgress: (event) => {
					const target = items.find((entry) => entry.id === next.id);
					if (!target) return;
					if (target.status === 'cancelled') return;
					target.status = event.phase;
					target.progress = event.progress;
					target.etaSeconds = event.etaSeconds;
					target.isRetrying = pendingRetry !== null || Boolean(event.retrying);
					if (event.minFeasibleBytes !== undefined) {
						target.minFeasibleBytes = event.minFeasibleBytes;
					}
				}
			});

			pendingRetries.delete(next.id);
			const target = items.find((entry) => entry.id === next.id);
			if (target && target.status !== 'cancelled') {
				const elapsedMs =
					(typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
				const overshoot = result.outputBytes > target.targetBytes;
				telemetryStore.reportCompression({
					mode: target.mode,
					engine: resolveTelemetryEngine(target.mode, result.backend ?? target.lastBackend),
					codec: resolveCodec(target, result.outputName),
					audioCodec: target.videoOptions?.audioCodec ?? null,
					pass: passNumber,
					success: !overshoot,
					outcome: overshoot ? 'overshoot' : 'done',
					sourceBytes: target.sourceBytes,
					targetBytes: target.targetBytes,
					outputBytes: result.outputBytes,
					elapsedMs
				});

				target.status = 'done';
				target.progress = 100;
				target.etaSeconds = 0;
				target.isRetrying = false;
				if (pendingRetry) {
					target.retryCount += 1;
					if (result.outputBytes < pendingRetry.previous.bytes) {
						target.outputBlob = result.blob;
						target.outputBytes = result.outputBytes;
						target.outputName = result.outputName;
						target.lastVideoBitrateBps = result.usedVideoBitrateBps ?? pendingRetry.bitrateBps;
						target.effectiveTargetBytes =
							result.effectiveTargetBytes ?? pendingRetry.previous.effectiveTargetBytes;
						target.minFeasibleBytes =
							result.minFeasibleBytes ?? pendingRetry.previous.minFeasibleBytes;
						target.lastBackend = result.backend ?? pendingRetry.previous.lastBackend;
						target.retryErrorMessage = null;
					} else {
						target.outputBlob = pendingRetry.previous.blob;
						target.outputBytes = pendingRetry.previous.bytes;
						target.outputName = pendingRetry.previous.name;
						target.lastVideoBitrateBps = result.usedVideoBitrateBps ?? pendingRetry.bitrateBps;
						target.minFeasibleBytes =
							result.minFeasibleBytes ?? pendingRetry.previous.minFeasibleBytes;
						target.lastBackend = pendingRetry.previous.lastBackend;
						target.retryErrorMessage = 'Second pass was not smaller. Kept previous file.';
					}
				} else {
					target.outputBlob = result.blob;
					target.outputBytes = result.outputBytes;
					target.outputName = result.outputName;
					target.lastVideoBitrateBps = result.usedVideoBitrateBps ?? null;
					target.effectiveTargetBytes = result.effectiveTargetBytes ?? null;
					target.minFeasibleBytes = result.minFeasibleBytes ?? null;
					target.lastBackend = result.backend ?? null;
					target.retryErrorMessage = null;
				}
			}
		} catch (error) {
			pendingRetries.delete(next.id);
			const target = items.find((entry) => entry.id === next.id);
			if (target) {
				if (!isAbortError(error) && target.status !== 'cancelled') {
					const elapsedMs =
						(typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
					const errorCode =
						error instanceof Error ? error.name || error.message : 'compression_error';
					telemetryStore.reportCompression({
						mode: target.mode,
						engine: resolveTelemetryEngine(
							target.mode,
							pendingRetry ? 'ffmpeg' : target.lastBackend
						),
						codec: resolveCodec(target),
						audioCodec: target.videoOptions?.audioCodec ?? null,
						pass: passNumber,
						success: false,
						outcome: 'error',
						sourceBytes: target.sourceBytes,
						targetBytes: target.targetBytes,
						outputBytes: null,
						elapsedMs,
						errorCode
					});
				}
				if (pendingRetry) {
					target.status = 'done';
					target.progress = 100;
					target.etaSeconds = 0;
					target.isRetrying = false;
					target.outputBlob = pendingRetry.previous.blob;
					target.outputBytes = pendingRetry.previous.bytes;
					target.outputName = pendingRetry.previous.name;
					target.lastVideoBitrateBps = pendingRetry.previous.lastVideoBitrateBps;
					target.effectiveTargetBytes = pendingRetry.previous.effectiveTargetBytes;
					target.minFeasibleBytes = pendingRetry.previous.minFeasibleBytes;
					target.lastBackend = pendingRetry.previous.lastBackend;
					if (!isAbortError(error)) {
						const reason = error instanceof Error ? error.message : 'Compression failed.';
						target.retryErrorMessage = `Second pass failed. Kept previous file. ${reason}`;
					}
				} else if (!isAbortError(error) && target.status !== 'cancelled') {
					target.status = 'error';
					target.etaSeconds = null;
					target.isRetrying = false;
					target.errorMessage = error instanceof Error ? error.message : 'Compression failed.';
				}
			}
		} finally {
			activeItemId = null;
			activeEngine = null;
			isProcessing = false;
			if (items.some((entry) => entry.status === 'waiting')) {
				void processNext();
			}
		}
	}

	function addFiles(files: File[], activeMode: MediaMode): void {
		let rejectedOtherMode: MediaMode | null = null;
		let rejectedUnsupported = 0;
		let addedWaiting = false;

		for (const file of files) {
			const detected = detectFileMode(file);
			if (!detected) {
				rejectedUnsupported += 1;
				continue;
			}
			if (detected !== activeMode) {
				rejectedOtherMode = detected;
				continue;
			}

			const lockedTargetBytes = settingsStore.targetBytes;
			const alreadyFits = file.size <= lockedTargetBytes;

			const item: QueueItem = {
				id: createId(),
				file,
				name: file.name,
				mode: activeMode,
				sourceBytes: file.size,
				targetBytes: lockedTargetBytes,
				targetLabel: formatTargetLabel(lockedTargetBytes),
				status: alreadyFits ? 'already-fits' : 'waiting',
				progress: alreadyFits ? 100 : 0,
				etaSeconds: null,
				outputBlob: alreadyFits ? file : null,
				outputBytes: alreadyFits ? file.size : null,
				outputName: alreadyFits ? file.name : null,
				errorMessage: null,
				isRetrying: false,
				lastVideoBitrateBps: null,
				effectiveTargetBytes: null,
				minFeasibleBytes: null,
				retryCount: 0,
				retryErrorMessage: null,
				lastBackend: null,
				videoOptions: activeMode === 'video' ? settingsStore.snapshotVideoOptions() : null,
				imageOptions: activeMode === 'image' ? settingsStore.snapshotImageOptions() : null
			};

			items.push(item);
			if (!alreadyFits) addedWaiting = true;
		}

		if (rejectedOtherMode === 'image') {
			showNotice("That's an image. Switch to Images to compress it.");
		} else if (rejectedOtherMode === 'video') {
			showNotice("That's a video. Switch to Video to compress it.");
		} else if (rejectedUnsupported > 0) {
			showNotice('Unsupported file format for this mode.');
		}

		if (addedWaiting) {
			void processNext();
		}
	}

	function updateItemTarget(id: string, targetBytes: number): void {
		const item = items.find((entry) => entry.id === id);
		if (!item) return;
		if (
			item.status === 'preparing' ||
			item.status === 'compressing' ||
			item.status === 'loading-engine'
		) {
			return;
		}

		pendingRetries.delete(id);
		item.targetBytes = targetBytes;
		item.targetLabel = formatTargetLabel(targetBytes);
		item.lastVideoBitrateBps = null;
		item.effectiveTargetBytes = null;
		item.minFeasibleBytes = null;
		item.retryCount = 0;
		item.retryErrorMessage = null;
		item.lastBackend = null;
		if (item.sourceBytes <= targetBytes) {
			item.status = 'already-fits';
			item.progress = 100;
			item.outputBlob = item.file;
			item.outputBytes = item.file.size;
			item.outputName = item.file.name;
			item.errorMessage = null;
			item.isRetrying = false;
		} else {
			item.status = 'waiting';
			item.progress = 0;
			item.etaSeconds = null;
			item.outputBlob = null;
			item.outputBytes = null;
			item.outputName = null;
			item.errorMessage = null;
			item.isRetrying = false;
			void processNext();
		}
	}

	function retryItem(id: string): void {
		const item = items.find((entry) => entry.id === id);
		if (!item) return;
		if (item.mode !== 'video' || item.status !== 'done') return;
		if (!item.outputBlob || item.outputBytes === null || !item.outputName) return;
		if (
			item.lastVideoBitrateBps === null ||
			item.lastVideoBitrateBps <= MIN_RETRY_VIDEO_BITRATE_BPS
		) {
			return;
		}

		const nextBitrateBps = computeRetryBitrateBps(
			item.lastVideoBitrateBps,
			item.effectiveTargetBytes ?? item.targetBytes,
			item.outputBytes
		);

		pendingRetries.set(id, {
			bitrateBps: nextBitrateBps,
			previous: {
				blob: item.outputBlob,
				bytes: item.outputBytes,
				name: item.outputName,
				lastVideoBitrateBps: item.lastVideoBitrateBps,
				effectiveTargetBytes: item.effectiveTargetBytes,
				minFeasibleBytes: item.minFeasibleBytes,
				lastBackend: item.lastBackend
			}
		});

		item.status = 'waiting';
		item.isRetrying = true;
		item.progress = 0;
		item.etaSeconds = null;
		item.errorMessage = null;
		item.retryErrorMessage = null;
		void processNext();
	}

	function removeItem(id: string): void {
		pendingRetries.delete(id);
		if (activeItemId === id && activeEngine) {
			activeEngine.cancel();
		}
		items = items.filter((entry) => entry.id !== id);
		resumeIfSpaceAvailable();
	}

	function cancelItem(id: string): void {
		const item = items.find((entry) => entry.id === id);
		if (!item) return;
		const pendingRetry = pendingRetries.get(id);
		if (item.status === 'waiting' && pendingRetry) {
			pendingRetries.delete(id);
			item.status = 'done';
			item.progress = 100;
			item.etaSeconds = 0;
			item.isRetrying = false;
			return;
		}
		if (
			item.status === 'preparing' ||
			item.status === 'compressing' ||
			item.status === 'loading-engine'
		) {
			if (pendingRetry) {
				if (activeItemId === id && activeEngine) {
					activeEngine.cancel();
				}
				return;
			}
			item.status = 'cancelled';
			item.progress = 0;
			item.etaSeconds = null;
			if (activeItemId === id && activeEngine) {
				activeEngine.cancel();
			}
		}
	}

	function clearAll(): void {
		pendingRetries.clear();
		if (activeEngine) {
			activeEngine.cancel();
		}
		items = [];
		memoryPaused = false;
		clearNotice();
	}

	function clearForMode(targetMode: MediaMode): void {
		const activeItem = activeItemId ? items.find((entry) => entry.id === activeItemId) : null;
		if (activeItem && activeItem.mode === targetMode && activeEngine) {
			activeEngine.cancel();
		}
		for (const item of items) {
			if (item.mode === targetMode) {
				pendingRetries.delete(item.id);
			}
		}
		items = items.filter((entry) => entry.mode !== targetMode);
		clearNotice();
		resumeIfSpaceAvailable();
	}

	return {
		get items() {
			return items;
		},
		get notice() {
			return notice;
		},
		get memoryUsedBytes() {
			return getMemoryUsedBytes();
		},
		get memoryLimitBytes() {
			return MAX_QUEUE_MEMORY_BYTES;
		},
		get memoryPaused() {
			return memoryPaused;
		},
		addFiles,
		updateItemTarget,
		retryItem,
		removeItem,
		cancelItem,
		clearAll,
		clearForMode,
		clearNotice
	};
}

export const queueStore = createQueueStore();
