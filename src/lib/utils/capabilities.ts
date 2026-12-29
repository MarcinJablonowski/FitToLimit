export interface RuntimeCapabilities {
	crossOriginIsolated: boolean;
	sharedArrayBuffer: boolean;
	multiThreadSupported: boolean;
	webCodecsSupported: boolean;
	opusSupported: boolean;
}

export function detectCapabilities(): RuntimeCapabilities {
	const crossOriginIsolated =
		typeof window !== 'undefined' ? Boolean(window.crossOriginIsolated) : false;
	const sharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined';
	const webCodecsSupported =
		typeof VideoDecoder !== 'undefined' && typeof VideoEncoder !== 'undefined';

	return {
		crossOriginIsolated,
		sharedArrayBuffer,
		multiThreadSupported: crossOriginIsolated && sharedArrayBuffer,
		webCodecsSupported,
		opusSupported: false
	};
}
