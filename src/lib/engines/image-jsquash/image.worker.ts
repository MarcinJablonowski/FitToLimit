import type { ImageCompressionOptions } from '$lib/core/types';
import {
	buildOutputFileName,
	detectInputFormat,
	formatToMime,
	loadJpeg,
	loadOxipng,
	loadPng,
	loadResize,
	loadWebp,
	resolveOutputFormat,
	type InputImageFormat,
	type OutputImageFormat
} from './codec-registry';

interface WorkerRequest {
	id: number;
	buffer: ArrayBuffer;
	fileName: string;
	mimeType: string;
	targetBytes: number;
	options: ImageCompressionOptions;
}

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

const MIN_DIMENSION = 320;
const RESIZE_STEP = 0.85;
const MAX_RESIZE_PASSES = 8;
const SAFETY_RATIO = 0.96;

function post(message: WorkerResponse, transfer?: Transferable[]): void {
	self.postMessage(message, { transfer });
}

async function decodeWithCanvas(buffer: ArrayBuffer, mimeType: string): Promise<ImageData> {
	const blob = new Blob([buffer], { type: mimeType || 'image/avif' });
	const bitmap = await createImageBitmap(blob);
	try {
		const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
		const context = canvas.getContext('2d');
		if (!context) {
			throw new Error('Could not initialize image decoding context.');
		}
		context.drawImage(bitmap, 0, 0);
		return context.getImageData(0, 0, bitmap.width, bitmap.height);
	} finally {
		bitmap.close();
	}
}

async function decodeImage(
	buffer: ArrayBuffer,
	inputFormat: InputImageFormat,
	mimeType: string
): Promise<ImageData> {
	try {
		if (inputFormat === 'jpeg') {
			const jpeg = await loadJpeg();
			return await jpeg.decode(buffer);
		}
		if (inputFormat === 'png') {
			const png = await loadPng();
			return await png.decode(buffer);
		}
		if (inputFormat === 'webp') {
			const webp = await loadWebp();
			return await webp.decode(buffer);
		}
	} catch {
		return decodeWithCanvas(buffer, mimeType);
	}
	return decodeWithCanvas(buffer, mimeType);
}

async function encodeImage(
	imageData: ImageData,
	format: OutputImageFormat,
	quality: number
): Promise<ArrayBuffer> {
	if (format === 'jpeg') {
		const jpeg = await loadJpeg();
		return jpeg.encode(imageData, { quality });
	}
	if (format === 'webp') {
		const webp = await loadWebp();
		return webp.encode(imageData, { quality });
	}
	const oxipng = await loadOxipng();
	return oxipng.optimise(imageData, { level: 2 });
}

async function resizeToMaxSide(imageData: ImageData, maxSide: number): Promise<ImageData> {
	const currentMax = Math.max(imageData.width, imageData.height);
	if (currentMax <= maxSide) {
		return imageData;
	}
	const scale = maxSide / currentMax;
	const width = Math.max(1, Math.round(imageData.width * scale));
	const height = Math.max(1, Math.round(imageData.height * scale));
	const { default: resize } = await loadResize();
	return resize(imageData, { width, height });
}

async function compressLossyToLimit(
	initialData: ImageData,
	format: OutputImageFormat,
	effectiveTarget: number,
	reportProgress: (progress: number) => void
): Promise<ArrayBuffer> {
	let currentData = initialData;
	let smallest: ArrayBuffer | null = null;

	for (let pass = 0; pass <= MAX_RESIZE_PASSES; pass++) {
		let low = pass === 0 ? 25 : 35;
		let high = pass === 0 ? 95 : 85;
		let bestUnderTarget: ArrayBuffer | null = null;
		const iterations = pass === 0 ? 7 : 6;

		const floorEncoded = await encodeImage(currentData, format, low);
		if (!smallest || floorEncoded.byteLength < smallest.byteLength) {
			smallest = floorEncoded;
		}
		if (floorEncoded.byteLength <= effectiveTarget) {
			bestUnderTarget = floorEncoded;
			low = low + 1;
			for (let step = 0; step < iterations - 1 && low <= high; step++) {
				const quality = Math.round((low + high) / 2);
				const encoded = await encodeImage(currentData, format, quality);

				if (encoded.byteLength <= effectiveTarget) {
					bestUnderTarget = encoded;
					low = quality + 1;
				} else {
					high = quality - 1;
				}

				const baseProgress = pass * 11;
				const stepProgress = ((step + 2) / iterations) * 11;
				reportProgress(Math.min(96, 15 + baseProgress + stepProgress));
			}
			return bestUnderTarget;
		}

		reportProgress(Math.min(96, 15 + (pass + 1) * 11));

		const currentMax = Math.max(currentData.width, currentData.height);
		const nextMax = Math.round(currentMax * RESIZE_STEP);
		if (nextMax < MIN_DIMENSION || nextMax >= currentMax) {
			break;
		}
		currentData = await resizeToMaxSide(currentData, nextMax);
	}

	if (!smallest) {
		throw new Error('Could not encode image.');
	}
	return smallest;
}

async function compressPngToLimit(
	initialData: ImageData,
	effectiveTarget: number,
	reportProgress: (progress: number) => void
): Promise<ArrayBuffer> {
	let currentData = initialData;
	let smallest: ArrayBuffer | null = null;

	for (let pass = 0; pass <= MAX_RESIZE_PASSES; pass++) {
		const encoded = await encodeImage(currentData, 'png', 100);
		if (!smallest || encoded.byteLength < smallest.byteLength) {
			smallest = encoded;
		}

		reportProgress(Math.min(96, 20 + ((pass + 1) / (MAX_RESIZE_PASSES + 1)) * 75));

		if (encoded.byteLength <= effectiveTarget) {
			return encoded;
		}

		const currentMax = Math.max(currentData.width, currentData.height);
		const nextMax = Math.round(currentMax * RESIZE_STEP);
		if (nextMax < MIN_DIMENSION || nextMax >= currentMax) {
			break;
		}
		currentData = await resizeToMaxSide(currentData, nextMax);
	}

	if (!smallest) {
		throw new Error('Could not encode PNG image.');
	}
	return smallest;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
	const { id, buffer, fileName, mimeType, targetBytes, options } = event.data;

	try {
		const inputFormat = detectInputFormat(fileName, mimeType);
		const outputFormat = resolveOutputFormat(inputFormat, options.format);
		const effectiveTarget = Math.max(1024, Math.floor(targetBytes * SAFETY_RATIO));

		post({
			id,
			type: 'progress',
			phase: 'loading-engine',
			progress: 5,
			etaSeconds: null
		});

		const decoded = await decodeImage(buffer, inputFormat, mimeType);

		post({
			id,
			type: 'progress',
			phase: 'compressing',
			progress: 12,
			etaSeconds: null
		});

		let workingData = decoded;
		if (options.maxSize !== 'auto') {
			const maxSide = Number(options.maxSize);
			if (Number.isFinite(maxSide) && maxSide > 0) {
				workingData = await resizeToMaxSide(decoded, maxSide);
			}
		}

		const report = (progress: number) => {
			post({
				id,
				type: 'progress',
				phase: 'compressing',
				progress,
				etaSeconds: null
			});
		};

		const outputBuffer =
			outputFormat === 'png'
				? await compressPngToLimit(workingData, effectiveTarget, report)
				: await compressLossyToLimit(workingData, outputFormat, effectiveTarget, report);

		post(
			{
				id,
				type: 'done',
				buffer: outputBuffer,
				mimeType: formatToMime(outputFormat),
				outputName: buildOutputFileName(fileName, outputFormat)
			},
			[outputBuffer]
		);
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Image compression failed.';
		post({
			id,
			type: 'error',
			message
		});
	}
};
