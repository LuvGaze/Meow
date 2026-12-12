import { get, writable, type Readable } from 'svelte/store';

export interface ToastItem {
	id: number;
	type: 'ok' | 'error' | 'info';
	text: string;
}

export interface ToastApi extends Readable<ToastItem[]> {
	ok: (text: string) => void;
	error: (text: string) => void;
	info: (text: string) => void;
	dismiss: (id: number) => void;
	current: () => ToastItem[];
}

let counter = 0;

/** 轻量 Toast：返回的对象的 subscribe 可直接配合 $toasts 使用 */
export function createToasts(): ToastApi {
	const store = writable<ToastItem[]>([]);

	function push(type: ToastItem['type'], text: string, duration = 3600) {
		const id = ++counter;
		store.update((items) => [...items, { id, type, text }]);
		setTimeout(() => {
			store.update((items) => items.filter((item) => item.id !== id));
		}, duration);
	}

	return {
		subscribe: store.subscribe,
		ok: (text: string) => push('ok', text),
		error: (text: string) => push('error', text, 5200),
		info: (text: string) => push('info', text),
		dismiss: (id: number) => store.update((items) => items.filter((item) => item.id !== id)),
		current: () => get(store)
	};
}
