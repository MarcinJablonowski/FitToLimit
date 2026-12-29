export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'fittolimit-theme';

function createThemeStore() {
	let current = $state<Theme>('dark');

	function init(): void {
		if (typeof document === 'undefined') return;
		const isDark = document.documentElement.classList.contains('dark');
		current = isDark ? 'dark' : 'light';
	}

	let transitionTimer: ReturnType<typeof setTimeout> | null = null;

	function set(theme: Theme): void {
		current = theme;
		if (typeof document === 'undefined') return;
		const root = document.documentElement;
		root.classList.add('theme-transition');
		root.classList.toggle('dark', theme === 'dark');
		if (transitionTimer) clearTimeout(transitionTimer);
		transitionTimer = setTimeout(() => {
			root.classList.remove('theme-transition');
			transitionTimer = null;
		}, 540);
		try {
			localStorage.setItem(STORAGE_KEY, theme);
		} catch {
			return;
		}
	}

	function toggle(): void {
		set(current === 'dark' ? 'light' : 'dark');
	}

	return {
		get current() {
			return current;
		},
		init,
		set,
		toggle
	};
}

export const themeStore = createThemeStore();
