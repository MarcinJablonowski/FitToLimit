import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
	envPrefix: ['VITE_', 'PUBLIC_'],
	plugins: [tailwindcss(), sveltekit()],
	esbuild:
		mode === 'production' ? { pure: ['console.log', 'console.info', 'console.debug'] } : undefined,
	optimizeDeps: {
		exclude: [
			'@jsquash/jpeg',
			'@jsquash/png',
			'@jsquash/oxipng',
			'@jsquash/webp',
			'@jsquash/resize',
			'@ffmpeg/ffmpeg',
			'@ffmpeg/util'
		]
	},
	worker: {
		format: 'es'
	},
	server: {
		headers: {
			'Cross-Origin-Opener-Policy': 'same-origin',
			'Cross-Origin-Embedder-Policy': 'require-corp'
		}
	},
	preview: {
		headers: {
			'Cross-Origin-Opener-Policy': 'same-origin',
			'Cross-Origin-Embedder-Policy': 'require-corp'
		}
	}
}));
