import { randomUUID } from 'node:crypto';
import { loadConfig } from './config';
import { AppError, ConflictError } from './errors';
import {
	currentToken,
	deleteFile,
	getFile,
	putFile,
	repoRef
} from './github';
import {
	backupMeta,
	invalidateMetaCache,
	readMeta,
	writeMeta,
	type ImageRecord,
	type MetaData
} from './meta';
import {
	assertAllowedImage,
	DEFAULT_UPLOAD_DIR,
	normalizeImageRoute,
	resolveImagePath,
	withSuffix
} from './paths';

import type { PublicImage } from '$lib/types';

export type { PublicImage };

export function toPublicImage(record: ImageRecord): PublicImage {
	return {
		id: record.id,
		path: record.path,
		filename: record.filename,
		size: record.size,
		md5: record.md5,
		title: record.title,
		description: record.description,
		tags: record.tags,
		createdAt: record.createdAt,
		updatedAt: record.updatedAt,
		status: record.status,
		lastError: record.lastError
	};
}

function findImage(data: MetaData, id: string): { index: number; record: ImageRecord } {
	const index = data.images.findIndex((item) => item.id === id);
	if (index < 0) {
		throw new AppError(404, '图片记录不存在，请刷新页面');
	}
	return { index, record: data.images[index] };
}

async function assertMetaSha(expected: string | null): Promise<{ data: MetaData; sha: string | null; raw: string | null }> {
	const snapshot = await readMeta(true);
	const currentSha = snapshot.sha ?? null;
	if (expected !== null && expected !== currentSha) {
		throw new ConflictError();
	}
	return snapshot;
}

async function fileExists(target: string): Promise<boolean> {
	const config = loadConfig();
	const file = await getFile(currentToken(), repoRef(config), target);
	return file !== null;
}

export interface UploadInput {
	file: File;
	md5: string;
	pathInput: string;
	title: string;
	description: string;
	tags: string[];
	metaSha: string | null;
}

export interface UploadResult {
	deduped: boolean;
	image: PublicImage;
	metaSha: string | null;
	fileSha: string;
}

/** 上传图片：MD5 查重 -> 上传到仓库 -> 更新元数据（SHA 乐观锁） */
export async function uploadImage(input: UploadInput): Promise<UploadResult> {
	const config = loadConfig();
	const token = currentToken();
	const { file, md5 } = input;

	const limitBytes = config.maxSizeKB * 1024;
	if (file.size > limitBytes) {
		throw new AppError(413, `文件大小 ${(file.size / 1024).toFixed(0)}KB 超过上限 ${config.maxSizeKB}KB`);
	}
	if (file.size === 0) {
		throw new AppError(400, '文件内容为空');
	}
	assertAllowedImage(file.name);

	const snapshot = await assertMetaSha(input.metaSha);

	// MD5 查重：命中已有记录直接返回原图外链，不新增 Git 提交
	if (md5) {
		const existing = snapshot.data.images.find((item) => item.md5 === md5 && item.status === 'ok');
		if (existing) {
			return {
				deduped: true,
				image: toPublicImage(existing),
				metaSha: snapshot.sha,
				fileSha: existing.fileSha ?? ''
			};
		}
	}

	const pathValue = input.pathInput.trim() || DEFAULT_UPLOAD_DIR;
	const basePath = resolveImagePath(pathValue, file.name);

	let target = basePath;
	let counter = 1;
	while (snapshot.data.images.some((item) => item.path === target) || (await fileExists(target))) {
		target = withSuffix(basePath, counter);
		counter += 1;
		if (counter > 100) {
			throw new AppError(500, '同名文件过多，请更换文件或自定义路径');
		}
	}

	const buffer = Buffer.from(await file.arrayBuffer());
	const uploaded = await putFile(token, repoRef(config), target, buffer, `upload: ${target}`);

	const now = new Date().toISOString();
	const record: ImageRecord = {
		id: randomUUID(),
		path: target,
		filename: target.split('/').pop() ?? file.name,
		size: file.size,
		md5,
		title: input.title.trim(),
		description: input.description.trim(),
		tags: input.tags,
		createdAt: now,
		updatedAt: now,
		status: 'ok',
		fileSha: uploaded.sha || undefined
	};

	try {
		await backupMeta(snapshot.raw);
		const result = await writeMeta(
			{ ...snapshot.data, images: [record, ...snapshot.data.images] },
			snapshot.sha,
			`meta: 新增图片 ${target}`
		);
		return {
			deduped: false,
			image: toPublicImage(record),
			metaSha: result.sha,
			fileSha: uploaded.sha
		};
	} catch (err) {
		// 元数据写入失败时回滚已上传的文件，保证仓库不出现孤儿图片
		try {
			await deleteFile(token, repoRef(config), target, uploaded.sha, `rollback: ${target}`);
		} catch {
			/* 回滚失败时保持原错误返回，避免掩盖真实原因 */
		}
		throw err;
	}
}

export interface UpdateInput {
	title: string;
	description: string;
	tags: string[];
	metaSha: string | null;
}

export async function updateImage(id: string, input: UpdateInput): Promise<{ image: PublicImage; metaSha: string }> {
	const snapshot = await assertMetaSha(input.metaSha);
	const { index, record } = findImage(snapshot.data, id);

	const updated: ImageRecord = {
		...record,
		title: input.title.trim(),
		description: input.description.trim(),
		tags: input.tags,
		updatedAt: new Date().toISOString()
	};
	const images = [...snapshot.data.images];
	images[index] = updated;

	await backupMeta(snapshot.raw);
	const result = await writeMeta({ ...snapshot.data, images }, snapshot.sha, `meta: 更新图片信息 ${record.path}`);
	return { image: toPublicImage(updated), metaSha: result.sha };
}

/**
 * 删除事务：先更新元数据标记 deleting，再删除仓库文件，
 * 最后清理元数据记录；任一步失败均标记 inconsistent 供后台重试。
 */
export async function deleteImage(id: string, metaSha: string | null): Promise<{ metaSha: string }> {
	const config = loadConfig();
	const token = currentToken();
	const snapshot = await assertMetaSha(metaSha);
	const { index, record } = findImage(snapshot.data, id);

	const markDeleting: MetaData = {
		...snapshot.data,
		images: snapshot.data.images.map((item) =>
			item.id === id ? { ...item, status: 'deleting' as const, updatedAt: new Date().toISOString() } : item
		)
	};
	await backupMeta(snapshot.raw);
	const marked = await writeMeta(markDeleting, snapshot.sha, `meta: 开始删除 ${record.path}`);

	let fileSha = record.fileSha ?? null;
	if (!fileSha) {
		const remote = await getFile(token, repoRef(config), record.path);
		fileSha = remote?.sha ?? null;
	}

	try {
		if (fileSha) {
			await deleteFile(token, repoRef(config), record.path, fileSha, `delete: ${record.path}`);
		}
	} catch (err) {
		await markInconsistent(id, record, (err as Error).message);
		throw new AppError(500, `删除仓库文件失败：${(err as Error).message}，已标记为数据不一致，可一键重试`);
	}

	try {
		const images = markDeleting.images.filter((item) => item.id !== id);
		const result = await writeMeta({ ...markDeleting, images }, marked.sha, `meta: 删除图片 ${record.path}`);
		return { metaSha: result.sha };
	} catch (err) {
		await markInconsistent(id, record, (err as Error).message);
		throw new AppError(500, `更新元数据失败：${(err as Error).message}，已标记为数据不一致，可一键重试`);
	}
}

async function markInconsistent(id: string, record: ImageRecord, message: string): Promise<void> {
	try {
		const latest = await readMeta(true);
		const images = latest.data.images.map((item) =>
			item.id === id
				? {
						...item,
						status: 'inconsistent' as const,
						lastError: message.slice(0, 300),
						updatedAt: new Date().toISOString()
					}
				: item
		);
		await writeMeta({ ...latest.data, images }, latest.sha, `meta: 删除失败标记 ${record.path}`);
	} catch {
		invalidateMetaCache();
	}
}

/** 一键重试：清理残留仓库文件并移除元数据记录 */
export async function retryDelete(id: string, metaSha: string | null): Promise<{ metaSha: string }> {
	const config = loadConfig();
	const token = currentToken();
	const snapshot = await assertMetaSha(metaSha);
	const { record } = findImage(snapshot.data, id);

	const remote = await getFile(token, repoRef(config), record.path);
	if (remote) {
		await deleteFile(token, repoRef(config), record.path, remote.sha, `delete(retry): ${record.path}`);
	}

	const images = snapshot.data.images.filter((item) => item.id !== id);
	await backupMeta(snapshot.raw);
	const result = await writeMeta({ ...snapshot.data, images }, snapshot.sha, `meta: 重试删除 ${record.path}`);
	return { metaSha: result.sha };
}

/** 批量增删标签：一次读、一次写，只产生一条 meta 提交 */
export async function batchUpdateTags(
	ids: string[],
	add: string[],
	remove: string[]
): Promise<{ images: PublicImage[]; metaSha: string; updated: number }> {
	const snapshot = await readMeta(true);
	const idSet = new Set(ids);
	const removeSet = new Set(remove);
	const now = new Date().toISOString();
	const changed: PublicImage[] = [];

	const images = snapshot.data.images.map((record) => {
		if (!idSet.has(record.id)) return record;
		const nextTags = record.tags.filter((tag) => !removeSet.has(tag));
		for (const tag of add) {
			if (!nextTags.includes(tag)) nextTags.push(tag);
		}
		const next = { ...record, tags: nextTags, updatedAt: now };
		changed.push(toPublicImage(next));
		return next;
	});

	if (changed.length === 0) {
		throw new AppError(404, '选中的图片不存在或已被删除');
	}

	await backupMeta(snapshot.raw);
	const result = await writeMeta(
		{ ...snapshot.data, images },
		snapshot.sha,
		`meta: 批量更新标签 ${changed.length} 张`
	);
	return { images: changed, metaSha: result.sha, updated: changed.length };
}

export interface SettingsInput {
	maxSizeKB: number;
	sessionDays: number;
	imageRoute: string;
	siteUrl: string;
	cdns: { name: string; url: string }[];
}

export function validateSettingsInput(input: SettingsInput): SettingsInput {
	const maxSizeKB = Number(input.maxSizeKB);
	if (!Number.isFinite(maxSizeKB) || maxSizeKB < 1 || maxSizeKB > 102400) {
		throw new AppError(400, '上传上限需在 1 ~ 102400 KB 之间');
	}
	const sessionDays = Number(input.sessionDays);
	if (!Number.isFinite(sessionDays) || sessionDays < 1 || sessionDays > 365) {
		throw new AppError(400, '会话有效期需在 1 ~ 365 天之间');
	}
	const imageRoute = normalizeImageRoute(input.imageRoute);
	const siteUrl = String(input.siteUrl ?? '').trim().replace(/\/+$/, '');
	if (siteUrl && !/^https?:\/\/[^\s]+$/i.test(siteUrl)) {
		throw new AppError(400, '站点地址必须以 http(s):// 开头');
	}
	const cdns = (input.cdns ?? [])
		.map((item) => ({ name: String(item.name ?? '').trim() || 'CDN', url: String(item.url ?? '').trim() }))
		.filter((item) => item.url.length > 0);
	for (const cdn of cdns) {
		if (!/^https?:\/\/[^\s]+$/i.test(cdn.url)) {
			throw new AppError(400, `CDN 地址不合法：${cdn.url}`);
		}
	}
	return { maxSizeKB: Math.round(maxSizeKB), sessionDays: Math.round(sessionDays), imageRoute, siteUrl, cdns };
}
