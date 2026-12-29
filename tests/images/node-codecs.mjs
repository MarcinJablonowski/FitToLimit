import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import jpegDecode, { init as initJpegDec } from '@jsquash/jpeg/decode.js';
import jpegEncode, { init as initJpegEnc } from '@jsquash/jpeg/encode.js';
import pngDecode, { init as initPng } from '@jsquash/png/decode.js';
import pngEncode from '@jsquash/png/encode.js';
import oxipngOptimise, { init as initOxipng } from '@jsquash/oxipng/optimise.js';
import webpDecode, { init as initWebpDec } from '@jsquash/webp/decode.js';
import webpEncode, { init as initWebpEnc } from '@jsquash/webp/encode.js';
import resize, { initResize } from '@jsquash/resize';

if (typeof globalThis.ImageData === 'undefined') {
	globalThis.ImageData = class ImageData {
		constructor(dataOrWidth, widthOrHeight, maybeHeight) {
			if (dataOrWidth instanceof Uint8ClampedArray) {
				this.data = dataOrWidth;
				this.width = widthOrHeight;
				this.height = maybeHeight ?? Math.floor(dataOrWidth.length / (widthOrHeight * 4));
			} else {
				this.width = dataOrWidth;
				this.height = widthOrHeight;
				this.data = new Uint8ClampedArray(this.width * this.height * 4);
			}
			this.colorSpace = 'srgb';
		}
	};
}

const currentDir = dirname(fileURLToPath(import.meta.url));
const rootDir = join(currentDir, '..', '..');

async function loadWasmModule(relativePath) {
	const bytes = await readFile(join(rootDir, relativePath));
	return WebAssembly.compile(bytes);
}

let initialized = false;

export async function initCodecs() {
	if (initialized) return;
	const [jpegDecMod, jpegEncMod, pngMod, oxipngMod, webpDecMod, webpEncMod, resizeMod] =
		await Promise.all([
			loadWasmModule('node_modules/@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm'),
			loadWasmModule('node_modules/@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm'),
			loadWasmModule('node_modules/@jsquash/png/codec/pkg/squoosh_png_bg.wasm'),
			loadWasmModule('node_modules/@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm'),
			loadWasmModule('node_modules/@jsquash/webp/codec/dec/webp_dec.wasm'),
			loadWasmModule('node_modules/@jsquash/webp/codec/enc/webp_enc.wasm'),
			loadWasmModule('node_modules/@jsquash/resize/lib/resize/pkg/squoosh_resize_bg.wasm')
		]);

	await Promise.all([
		initJpegDec(jpegDecMod),
		initJpegEnc(jpegEncMod),
		initPng(pngMod),
		initOxipng(oxipngMod),
		initWebpDec(webpDecMod),
		initWebpEnc(webpEncMod),
		initResize(resizeMod)
	]);

	initialized = true;
}

export {
	jpegDecode,
	jpegEncode,
	pngDecode,
	pngEncode,
	oxipngOptimise,
	webpDecode,
	webpEncode,
	resize
};
