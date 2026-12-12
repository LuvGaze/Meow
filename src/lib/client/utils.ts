import SparkMD5 from 'spark-md5';

export function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
	const units = ['B', 'KB', 'MB', 'GB'];
	const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
	const value = bytes / Math.pow(1024, index);
	return `${value >= 10 || index === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`;
}

export function formatDate(iso: string): string {
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return iso;
	const pad = (n: number) => `${n}`.padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 计算文件 MD5，用于上传前查重 */
export function md5File(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			try {
				const buffer = reader.result as ArrayBuffer;
				resolve(SparkMD5.ArrayBuffer.hash(buffer));
			} catch (err) {
				reject(err);
			}
		};
		reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'));
		reader.readAsArrayBuffer(file);
	});
}

export async function copyText(text: string): Promise<boolean> {
	try {
		if (navigator.clipboard && window.isSecureContext) {
			await navigator.clipboard.writeText(text);
			return true;
		}
		const textarea = document.createElement('textarea');
		textarea.value = text;
		textarea.style.position = 'fixed';
		textarea.style.opacity = '0';
		document.body.appendChild(textarea);
		textarea.select();
		const ok = document.execCommand('copy');
		document.body.removeChild(textarea);
		return ok;
	} catch {
		return false;
	}
}

export function parseTags(input: string): string[] {
	return Array.from(
		new Set(
			input
				.split(/[,，\s]+/)
				.map((tag) => tag.trim())
				.filter((tag) => tag.length > 0)
		)
	);
}

export function buildLinks(origin: string, imageRoute: string, path: string, title: string) {
	const prefix = imageRoute.replace(/^\/+|\/+$/g, '');
	const url = prefix ? `${origin}/${prefix}/${path}` : `${origin}/${path}`;
	const safeTitle = title || path.split('/').pop() || 'image';
	return {
		url,
		markdown: `![${safeTitle}](${url})`,
		html: `<img src="${url}" alt="${safeTitle}" />`
	};
}

/**
 * 缩略图地址：通过 weserv 图片服务按宽度缩放并转 WebP，
 * 避免画廊直接加载几 MB 的原图（这是画廊卡顿的主因）。
 * 只对公开可访问的地址有效；加载失败时由调用方回退到原图。
 */
export function thumbUrl(url: string, width = 480): string {
	if (!/^https?:\/\//i.test(url)) return url;
	const target = url.replace(/^https?:\/\//i, '');
	return `https://images.weserv.nl/?url=${encodeURIComponent(target)}&w=${width}&output=webp&q=72`;
}

