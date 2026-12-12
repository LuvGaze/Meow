import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, loadConfig } from './config';
import { GithubError, currentToken, getFile, listDir, putFile, repoRef } from './github';
import { AppError, ConflictError, MetaParseError } from './errors';

export const META_PATH = 'meta/images.json';
export const BACKUP_DIR = 'meta/backup';

export type ImageStatus = 'ok' | 'deleting' | 'inconsistent';

export interface ImageRecord {
	id: string;
	/** 仓库内的相对路径，例如 2026/12/demo.webp */
	path: string;
	filename: string;
	size: number;
	md5: string;
	title: string;
	description: string;
	tags: string[];
	createdAt: string;
	updatedAt: string;
	status: ImageStatus;
	lastError?: string;
	/** 上传成功后 GitHub 返回的文件 SHA，删除时复用 */
	fileSha?: string;
}

export interface MetaData {
	version: number;
	updatedAt: string;
	images: ImageRecord[];
}

export interface MetaSnapshot {
	data: MetaData;
	sha: string | null;
	raw: string | null;
}

export function emptyMeta(): MetaData {
	return { version: 1, updatedAt: new Date().toISOString(), images: [] };
}

export function parseMeta(raw: string): MetaData {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		throw new MetaParseError();
	}
	if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as MetaData).images)) {
		throw new MetaParseError('元数据格式不正确（缺少 images 数组），请回滚最近的备份');
	}
	const data = parsed as MetaData;
	return {
		version: typeof data.version === 'number' ? data.version : 1,
		updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
		images: data.images.filter((item) => item && typeof item === 'object').map(normalizeImage)
	};
}

function normalizeImage(input: ImageRecord): ImageRecord {
	return {
		id: String(input.id ?? ''),
		path: String(input.path ?? ''),
		filename: String(input.filename ?? (input.path ? input.path.split('/').pop() : '')),
		size: Number(input.size ?? 0),
		md5: String(input.md5 ?? ''),
		title: String(input.title ?? ''),
		description: String(input.description ?? ''),
		tags: Array.isArray(input.tags) ? input.tags.map((tag) => String(tag)).filter(Boolean) : [],
		createdAt: String(input.createdAt ?? new Date().toISOString()),
		updatedAt: String(input.updatedAt ?? input.createdAt ?? new Date().toISOString()),
		status: input.status === 'deleting' || input.status === 'inconsistent' ? input.status : 'ok',
		lastError: input.lastError ? String(input.lastError) : undefined,
		fileSha: input.fileSha ? String(input.fileSha) : undefined
	};
}

interface MetaCache {
	key: string;
	data: MetaData;
	sha: string | null;
	raw: string | null;
	at: number;
}

// 内存缓存 60 秒：画廊频繁刷新时不再每次都打 GitHub API
const CACHE_TTL = 60_000;
/** 磁盘缓存：冷启动/网络抖动时仍能立即渲染画廊，避免整页等待 GitHub */
const DISK_CACHE_PATH = path.join(DATA_DIR, 'cache', 'meta.json');
let cache: MetaCache | null = null;

function cacheKey(owner: string, repo: string, branch: string): string {
	return `${owner}/${repo}@${branch}`;
}

function writeDiskCache(key: string, data: MetaData, sha: string | null, raw: string | null): void {
	try {
		fs.mkdirSync(path.dirname(DISK_CACHE_PATH), { recursive: true });
		fs.writeFileSync(
			DISK_CACHE_PATH,
			JSON.stringify({ key, sha, raw, at: Date.now() }),
			'utf-8'
		);
	} catch {
		/* 磁盘不可写时仅使用内存缓存 */
	}
}

function readDiskCache(key: string): MetaSnapshot | null {
	try {
		const parsed = JSON.parse(fs.readFileSync(DISK_CACHE_PATH, 'utf-8')) as {
			key?: string;
			sha?: string | null;
			raw?: string | null;
		};
		if (parsed.key !== key || !parsed.raw) return null;
		return { data: parseMeta(parsed.raw), sha: parsed.sha ?? null, raw: parsed.raw };
	} catch {
		return null;
	}
}

export function invalidateMetaCache(): void {
	cache = null;
}

/** 读取 meta/images.json，返回内容 + 文件 SHA（用于并发校验） */
export async function readMeta(force = false): Promise<MetaSnapshot> {
	const config = loadConfig();
	const key = cacheKey(config.repo.owner, config.repo.repo, config.repo.branch);
	if (!force && cache && cache.key === key && Date.now() - cache.at < CACHE_TTL) {
		return { data: cache.data, sha: cache.sha, raw: cache.raw };
	}
	const token = currentToken();
	let file;
	try {
		file = await getFile(token, repoRef(config), META_PATH);
	} catch (err) {
		// 网络异常/限流时先回退到磁盘快照，保证画廊不会整页失败；
		// 写入前的强制刷新（force）必须拿到真实 SHA，因此不回退
		if (!force) {
			const disk = readDiskCache(key);
			if (disk) {
				cache = { key, data: disk.data, sha: disk.sha, raw: disk.raw, at: Date.now() };
				return disk;
			}
		}
		throw err;
	}
	if (!file) {
		const data = emptyMeta();
		cache = { key, data, sha: null, raw: null, at: Date.now() };
		writeDiskCache(key, data, null, null);
		return { data, sha: null, raw: null };
	}
	const data = parseMeta(file.raw);
	cache = { key, data, sha: file.sha, raw: file.raw, at: Date.now() };
	writeDiskCache(key, data, file.sha, file.raw);
	return { data, sha: file.sha, raw: file.raw };
}

/** 写入 meta/images.json，传入当前 SHA 做乐观锁；SHA 不匹配时抛出 409 */
export async function writeMeta(
	data: MetaData,
	sha: string | null,
	message: string
): Promise<{ sha: string }> {
	const config = loadConfig();
	const token = currentToken();
	const next: MetaData = { ...data, updatedAt: new Date().toISOString() };
	const raw = `${JSON.stringify(next, null, 2)}\n`;
	try {
		const result = await putFile(token, repoRef(config), META_PATH, raw, message, sha);
		invalidateMetaCache();
		writeDiskCache(cacheKey(config.repo.owner, config.repo.repo, config.repo.branch), next, result.sha, raw);
		return { sha: result.sha };
	} catch (err) {
		if (err instanceof GithubError && (err.statusCode === 409 || err.statusCode === 422)) {
			throw new ConflictError();
		}
		throw err;
	}
}

/**
 * 修改元数据前自动生成带时间戳的备份副本（meta/backup/）。
 * 备份失败只记录告警，不阻断主流程。
 */
export async function backupMeta(raw: string | null | undefined): Promise<string | null> {
	if (!raw) return null;
	const config = loadConfig();
	const token = currentToken();
	const stamp = new Date().toISOString().replace(/[:]/g, '').replace(/\..+$/, '').replace('T', '-');
	const target = `${BACKUP_DIR}/images-${stamp}.json`;
	try {
		await putFile(token, repoRef(config), target, raw, `chore: 备份元数据 ${stamp}`);
		return target;
	} catch (err) {
		console.warn(`[meta] 备份元数据失败：${(err as Error).message}`);
		return null;
	}
}

/** 回滚到最近一次可用备份 */
export async function restoreLatestBackup(): Promise<{ file: string }> {
	const config = loadConfig();
	const token = currentToken();
	const entries = await listDir(token, repoRef(config), BACKUP_DIR);
	const candidates = entries
		.filter((entry) => entry.name.endsWith('.json'))
		.sort((a, b) => b.name.localeCompare(a.name));
	if (candidates.length === 0) {
		throw new AppError(404, '没有可用的元数据备份');
	}
	const latest = candidates[0];
	const backup = await getFile(token, repoRef(config), latest.path);
	if (!backup) {
		throw new AppError(404, '备份文件读取失败，请换一个备份重试');
	}
	// 先校验备份内容，避免把损坏的备份写回主文件
	parseMeta(backup.raw);
	const current = await getFile(token, repoRef(config), META_PATH);
	await putFile(
		token,
		repoRef(config),
		META_PATH,
		backup.raw,
		`fix: 回滚元数据至备份 ${latest.name}`,
		current?.sha ?? null
	);
	invalidateMetaCache();
	return { file: latest.name };
}
