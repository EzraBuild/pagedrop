export type Theme = 'dark' | 'light';

const KEY = 'pagedrop:theme';

export function currentTheme(): Theme {
	return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

export function setTheme(t: Theme): void {
	document.documentElement.dataset.theme = t;
	try {
		localStorage.setItem(KEY, t);
	} catch {
		// Storage blocked: the choice lasts for this page only.
	}
}
