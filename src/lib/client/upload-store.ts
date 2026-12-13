import { get, writable } from 'svelte/store';
import { md5File } from './utils';

export type UploadStatus = 'hashing' | 'pending' | 'uploading' | 'done' | 'duplicate' | 'error';

export interface UploadTask {
	id: number;
	name: string;
	size: number;
	preview: string;
	md5: string;
	status: UploadStatus;
	message: string;
	url: string;
	uploaded: number;
	speed: number;
	progress: number;
}

/**
 * 全局单例上传队列：
 * - 上传在模块作用域内进行，切换路由不会中断、也不会丢失进度
 * - File 对象保存在内存 Map 中（不放进 store，避免响应式代理大对象）
 */
const tasksStore = writable<UploadTask[]>([]);
export const uploadTasks = { subscribe: tasksStore.subscribe };

/** 队列运行状态与冲突标记，供全局进度条与页面共用 */
export const uploadMeta = writable<{ running: boolean; conflict: boolean }>({
	running: false,
	conflict: false
});

/** 自定义存储路径，跨页面保留 */
export const uploadPath = writable('image');

const fileMap = new Map<number, File>();
let metaSha: string | null = null;
let queueRunning = false;
let counter = 0;

function update(id: number, patch: Partial<UploadTask>): void {
	tasksStore.update((items) => items.map((item) => (item.id === id ? { ...item, ...patch } : item)));
}

export function setMetaSha(sha: string | null): void {
	metaSha = sha;
}

export function resetConflict(): void {
	uploadMeta.update((state) => ({ ...state, conflict: false }));
}

/** 添加文件到队列，返回被拒绝的提示信息 */
export function addFiles(files: FileList | File[], maxBytes: number): string[] {
	const rejected: string[] = [];
	for (const file of Array.from(files)) {
		if (file.size > maxBytes) {
			rejected.push(`${file.name} 超过上限 ${(maxBytes / 1024).toFixed(0)}KB`);
			continue;
		}
		const task: UploadTask = {
			id: ++counter,
			name: file.name,
			size: file.size,
			preview: URL.createObjectURL(file),
			md5: '',
			status: 'hashing',
			message: '计算 MD5…',
			url: '',
			uploaded: 0,
			speed: 0,
			progress: 0
		};
		fileMap.set(task.id, file);
		tasksStore.update((items) => [...items, task]);
		md5File(file)
			.then((md5) => update(task.id, { md5, status: 'pending', message: '待上传' }))
			.catch(() => update(task.id, { status: 'error', message: '读取文件失败' }));
	}
	return rejected;
}

export function removeTask(id: number): void {
	const task = get(tasksStore).find((item) => item.id === id);
	if (task) URL.revokeObjectURL(task.preview);
	fileMap.delete(id);
	tasksStore.update((items) => items.filter((item) => item.id !== id));
}

export function clearFinished(): void {
	const finished = get(tasksStore).filter(
		(item) => item.status === 'done' || item.status === 'duplicate' || item.status === 'error'
	);
	for (const task of finished) {
		URL.revokeObjectURL(task.preview);
		fileMap.delete(task.id);
	}
	tasksStore.update((items) => items.filter((item) => !finished.some((f) => f.id === item.id)));
}

export function retryTask(id: number): void {
	update(id, { status: 'pending', message: '待重试', uploaded: 0, speed: 0, progress: 0 });
}

function uploadOne(task: UploadTask): Promise<'ok' | 'conflict' | 'error'> {
	const file = fileMap.get(task.id);
	if (!file) {
		update(task.id, { status: 'error', message: '文件已失效，请重新选择' });
		return Promise.resolve('error');
	}

	update(task.id, { status: 'uploading', message: '上传中…', uploaded: 0, speed: 0, progress: 0 });

	const form = new FormData();
	form.append('file', file);
	form.append('md5', task.md5);
	form.append('path', get(uploadPath));
	form.append('title', '');
	form.append('description', '');
	form.append('tags', '');
	if (metaSha) form.append('metaSha', metaSha);

	return new Promise((resolve) => {
		const xhr = new XMLHttpRequest();
		xhr.open('POST', '/api/upload');

		let lastTime = performance.now();
		let lastLoaded = 0;
		let smoothed = 0;

		xhr.upload.onprogress = (event) => {
			const now = performance.now();
			const dt = (now - lastTime) / 1000;
			const delta = event.loaded - lastLoaded;
			if (dt >= 0.2) {
				const instant = Math.max(delta, 0) / dt;
				smoothed = smoothed > 0 ? smoothed * 0.7 + instant * 0.3 : instant;
				lastTime = now;
				lastLoaded = event.loaded;
			}
			const total = event.lengthComputable && event.total > 0 ? event.total : file.size;
			update(task.id, {
				uploaded: event.loaded,
				speed: smoothed,
				progress: Math.min(100, Math.round((event.loaded / total) * 100)),
				message: event.loaded >= total ? '服务端写入仓库中…' : '上传中…'
			});
		};

		xhr.onerror = () => {
			update(task.id, { status: 'error', message: '网络中断，上传失败', speed: 0 });
			resolve('error');
		};

		xhr.onabort = () => {
			update(task.id, { status: 'error', message: '上传已取消', speed: 0 });
			resolve('error');
		};

		xhr.onload = () => {
			let result: Record<string, unknown> = {};
			try {
				result = JSON.parse(xhr.responseText || '{}');
			} catch {
				result = {};
			}
			if (xhr.status === 409) {
				update(task.id, { status: 'error', message: '元数据已被其他操作修改', speed: 0 });
				uploadMeta.update((state) => ({ ...state, conflict: true }));
				resolve('conflict');
				return;
			}
			if (xhr.status < 200 || xhr.status >= 300) {
				update(task.id, {
					status: 'error',
					message: String(result.error ?? `上传失败（${xhr.status}）`),
					speed: 0
				});
				resolve('error');
				return;
			}
			metaSha = (result.metaSha as string | null) ?? metaSha;
			update(task.id, {
				status: result.deduped ? 'duplicate' : 'done',
				message: result.deduped ? 'MD5 命中已有图片，已复用原图' : '上传成功',
				url: String(result.url ?? ''),
				progress: 100,
				uploaded: task.size,
				speed: 0
			});
			resolve('ok');
		};

		xhr.send(form);
	});
}

/** 顺序上传队列中所有待上传/失败的文件 */
export async function startUpload(): Promise<'ok' | 'none' | 'conflict'> {
	if (queueRunning) return 'none';
	const pending = get(tasksStore).filter(
		(item) => item.status === 'pending' || item.status === 'error'
	);
	if (pending.length === 0) return 'none';

	queueRunning = true;
	uploadMeta.update((state) => ({ ...state, running: true, conflict: false }));
	let outcome: 'ok' | 'conflict' = 'ok';

	for (const task of pending) {
		const result = await uploadOne(task);
		if (result === 'conflict') {
			outcome = 'conflict';
			break;
		}
	}

	queueRunning = false;
	uploadMeta.update((state) => ({ ...state, running: false }));
	return outcome;
}

export function hasActiveUploads(): boolean {
	return get(tasksStore).some((item) => item.status === 'uploading' || item.status === 'pending');
}
