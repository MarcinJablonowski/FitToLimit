import type { ImageCompressionOptions } from '$lib/core/types';
import type { CompressionEngine, CompressionJob, CompressionResult } from '../engine.interface';

type WorkerResponse =
	| {
			id: number;
			type: 'progress';
			phase: 'loading-engine' | 'compressing';
			progress: number;
			etaSeconds: number | null;
	  }
	| {
			id: number;
			type: 'done';
			buffer: ArrayBuffer;
			mimeType: string;
			outputName: string;
	  }
	| {
			id: number;
			type: 'error';
			message: string;
	  };

const DEFAULT_IMAGE_OPTIONS: ImageCompressionOptions = {
	format: 'original',
	maxSize: 'auto'
};

export class JsquashImageEngine implements CompressionEngine {
	readonly kind = 'image' as const;

	private worker: Worker | null = null;
	private nextRequestId = 1;
	private activeReject: ((reason: Error) => void) | null = null;
	private isBusy = false;
	private cancelled = false;

	private ensureWorker(): Worker {
		if (!this.worker) {
			this.worker = new Worker(new URL('./image.worker.ts', import.meta.url), {
				type: 'module'
			});
		}
		return this.worker;
	}

	async compress(job: CompressionJob): Promise<CompressionResult> {
		if (this.isBusy || this.activeReject) {
			throw new Error('Another image compression is already running.');
		}

		this.isBusy = true;
		this.cancelled = false;
		job.onProgress({ phase: 'preparing', progress: 0, etaSeconds: null });

		let buffer: ArrayBuffer;
		try {
			buffer = await job.file.arrayBuffer();
		} catch (error) {
			this.isBusy = false;
			throw error;
		}

		if (this.cancelled) {
			this.isBusy = false;
			throw new DOMException('Compression cancelled', 'AbortError');
		}

		const worker = this.ensureWorker();
		const id = this.nextRequestId++;
		const options = job.imageOptions ?? DEFAULT_IMAGE_OPTIONS;

		return new Promise<CompressionResult>((resolve, reject) => {
			this.activeReject = reject;

			const cleanup = () => {
				worker.removeEventListener('message', handleMessage);
				worker.removeEventListener('error', handleError);
				if (this.activeReject === reject) {
					this.activeReject = null;
				}
				this.isBusy = false;
			};

			const handleMessage = (event: MessageEvent<WorkerResponse>) => {
				const data = event.data;
				if (data.id !== id) return;

				if (data.type === 'progress') {
					job.onProgress({
						phase: data.phase,
						progress: data.progress,
						etaSeconds: data.etaSeconds
					});
					return;
				}

				cleanup();

				if (data.type === 'error') {
					reject(new Error(data.message));
					return;
				}

				const blob = new Blob([data.buffer], { type: data.mimeType });
				resolve({
					blob,
					outputName: data.outputName,
					outputBytes: blob.size
				});
			};

			const handleError = (event: ErrorEvent) => {
				cleanup();
				reject(new Error(event.message || 'Image worker crashed.'));
			};

			worker.addEventListener('message', handleMessage);
			worker.addEventListener('error', handleError);

			try {
				worker.postMessage(
					{
						id,
						buffer,
						fileName: job.file.name,
						mimeType: job.file.type,
						targetBytes: job.targetBytes,
						options: {
							format: options.format,
							maxSize: options.maxSize
						}
					},
					[buffer]
				);
			} catch (error) {
				cleanup();
				reject(error instanceof Error ? error : new Error('Could not start image compression.'));
			}
		});
	}

	cancel(): void {
		this.cancelled = true;
		if (this.worker) {
			this.worker.terminate();
			this.worker = null;
		}
		if (this.activeReject) {
			const reject = this.activeReject;
			this.activeReject = null;
			this.isBusy = false;
			reject(new DOMException('Compression cancelled', 'AbortError'));
		}
	}

	dispose(): void {
		this.cancel();
	}
}
