import { AppError } from './errors';

const ILLEGAL_CHARS = /[<>:"|?*\u0000-\u001f]/g;
const ALLOWED_EXTENSIONS = new Set([
	'png',
	'jpg',
	'jpeg',
	'gif',
	'webp',
	'avif',
	'svg',
	'bmp',
	'ico'
]);

export function getExtension(filename: string): string {
	const index = filename.lastIndexOf('.');
	return index >= 0 ? filename.slice(index + 1).toLowerCase() : '';
}

export function assertAllowedImage(filename: string): string {
	const ext = getExtension(filename);
	if (!ALLOWED_EXTENSIONS.has(ext)) {
		throw new AppError(400, `不支持的文件类型：${ext || '未知'}，仅支持 ${[...ALLOWED_EXTENSIONS].join('、')}`);
	}
	return ext;
}

function cleanSegment(segment: string): string {
	return segment
		.replace(ILLEGAL_CHARS, '')
		.replace(/^[.\s]+|[.\s]+$/g, '')
		.trim();
}

/**
 * 规范化自定义存储路径：
 * - 禁止 ../ 、绝对路径、反斜杠
 * - 过滤非法字符，丢弃空段
 * - 未指定文件名时使用原文件名
 */
export function resolveImagePath(inputPath: string, originalName: string): string {
	const fallbackName = cleanSegment(
		String(originalName ?? '')
			.replace(/\\/g, '/')
			.split('/')
			.pop() ?? ''
	);
	if (!fallbackName) {
		throw new AppError(400, '文件名不合法');
	}

	let raw = String(inputPath ?? '')
		.trim()
		.replace(/\\/g, '/');

	if (raw.includes('..')) {
		throw new AppError(400, '自定义存储路径不能包含 ".."');
	}
	raw = raw.replace(/^[a-zA-Z]:/, '').replace(/^\/+/, '');

	const segments = raw
		.split('/')
		.map(cleanSegment)
		.filter((segment) => segment.length > 0);

	let filename = fallbackName;
	let directories = segments;
	const last = segments[segments.length - 1];
	if (last && /\.[a-zA-Z0-9]{1,8}$/.test(last)) {
		filename = last;
		directories = segments.slice(0, -1);
	}

	return [...directories, filename].join('/');
}

/** 按日期生成默认目录，例如 2026/12 */
export function defaultDateDir(date = new Date()): string {
	const year = date.getFullYear();
	const month = `${date.getMonth() + 1}`.padStart(2, '0');
	return `${year}/${month}`;
}

/** 文件名冲突时追加 -1、-2 后缀 */
export function withSuffix(filePath: string, index: number): string {
	const slash = filePath.lastIndexOf('/');
	const dir = slash >= 0 ? filePath.slice(0, slash + 1) : '';
	const name = slash >= 0 ? filePath.slice(slash + 1) : filePath;
	const dot = name.lastIndexOf('.');
	if (dot <= 0) return `${dir}${name}-${index}`;
	return `${dir}${name.slice(0, dot)}-${index}${name.slice(dot)}`;
}

/** 拼接对外访问地址：siteUrl > 当前请求域名 */
export function buildImageUrl(siteUrl: string, origin: string, imageRoute: string, filePath: string): string {
	const base = (siteUrl || origin).replace(/\/+$/, '');
	const prefix = imageRoute.replace(/^\/+|\/+$/g, '');
	return prefix ? `${base}/${prefix}/${filePath}` : `${base}/${filePath}`;
}

/** 简单校验自定义路由前缀 */
export function normalizeImageRoute(input: string): string {
	const value = String(input ?? '')
		.trim()
		.replace(/^\/+|\/+$/g, '');
	if (value.includes('..') || /[<>:"|?*\\\s]/.test(value)) {
		throw new AppError(400, '图片路由只能包含字母、数字、- 和 /');
	}
	return value;
}
