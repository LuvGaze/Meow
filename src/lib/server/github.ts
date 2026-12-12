import type { AppConfig, RepoConfig } from './config';
import { getGithubToken } from './crypto';
import { AppError } from './errors';

const API_BASE = 'https://api.github.com';

export class GithubError extends AppError {
	statusCode: number;

	constructor(statusCode: number, message: string, status = 502) {
		super(status, message);
		this.name = 'GithubError';
		this.statusCode = statusCode;
	}
}

/** 将 GitHub 的状态码翻译成清晰的中文提示，绝不静默吞掉报错 */
function describeError(statusCode: number, body: string): string {
	if (statusCode === 401) return 'GitHub Token 无效或已过期，请重新配置（401）';
	if (statusCode === 403) {
		if (/rate limit/i.test(body)) return 'GitHub 请求触发限流，请稍后再试（403）';
		return 'GitHub 权限不足，请确认 Token 具备该仓库的读写权限（403）';
	}
	if (statusCode === 404) return 'GitHub 仓库或文件不存在，请检查仓库信息与 Token 权限（404）';
	if (statusCode === 409) return 'GitHub 仓库状态冲突，请稍后重试（409）';
	if (statusCode === 422) return 'GitHub 拒绝了本次写入（422），可能是文件已存在或参数非法';
	if (statusCode === 429) return 'GitHub 请求过于频繁，请稍后再试（429）';
	return `GitHub 接口返回异常状态码 ${statusCode}`;
}

interface RequestOptions {
	method?: string;
	body?: unknown;
	rawAccept?: boolean;
	headers?: Record<string, string>;
}

async function githubFetch(token: string, apiPath: string, options: RequestOptions = {}): Promise<Response> {
	if (!token) {
		throw new AppError(400, 'GitHub Token 未配置，请先完成初始化向导或在环境变量中配置');
	}
	const headers: Record<string, string> = {
		Authorization: `Bearer ${token}`,
		Accept: options.rawAccept ? 'application/vnd.github.raw' : 'application/vnd.github+json',
		'X-GitHub-Api-Version': '2022-11-28',
		'User-Agent': 'meow',
		...options.headers
	};
	if (options.body !== undefined) {
		headers['Content-Type'] = 'application/json';
	}

	let response: Response;
	try {
		response = await fetch(`${API_BASE}${apiPath}`, {
			method: options.method ?? 'GET',
			headers,
			body: options.body !== undefined ? JSON.stringify(options.body) : undefined
		});
	} catch (err) {
		const cause = (err as { cause?: { message?: string; code?: string } }).cause;
		const detail = cause?.code || cause?.message || (err as Error).message;
		throw new AppError(502, `无法连接 GitHub API（${detail}），请检查服务器网络或代理设置`);
	}

	if (!response.ok) {
		let body = '';
		try {
			body = await response.text();
		} catch {
			/* ignore */
		}
		throw new GithubError(response.status, describeError(response.status, body));
	}
	return response;
}

export function repoRef(config: AppConfig): RepoConfig {
	return config.repo;
}

export function repoPath(owner: string, repo: string): string {
	return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

export interface RepoInfo {
	defaultBranch: string;
	private: boolean;
	canPush: boolean;
	fullName: string;
	/** GitHub 统计的仓库体积（KB，含历史版本） */
	sizeKb: number;
}

/** 仓库信息缓存：画廊/设置页展示体积与可见性，避免每次请求都打 GitHub API */
let repoInfoCache: { key: string; info: RepoInfo; at: number } | null = null;

export async function getRepoInfo(config: AppConfig): Promise<RepoInfo | null> {
	const key = `${config.repo.owner}/${config.repo.repo}`;
	if (repoInfoCache && repoInfoCache.key === key && Date.now() - repoInfoCache.at < 10 * 60_000) {
		return repoInfoCache.info;
	}
	try {
		const info = await checkRepoAccess(currentToken(), config.repo.owner, config.repo.repo);
		repoInfoCache = { key, info, at: Date.now() };
		return info;
	} catch {
		return null;
	}
}

export async function getRepoVisibility(config: AppConfig): Promise<boolean | null> {
	const info = await getRepoInfo(config);
	return info ? info.private : null;
}

/** 校验 Token 对该仓库的读权限与写入权限（push） */
export async function checkRepoAccess(
	token: string,
	owner: string,
	repo: string
): Promise<RepoInfo> {
	const response = await githubFetch(token, repoPath(owner, repo));
	const data = (await response.json()) as {
		default_branch?: string;
		private?: boolean;
		full_name?: string;
		size?: number;
		permissions?: { push?: boolean; admin?: boolean };
	};
	const canPush = data.permissions?.push === true || data.permissions?.admin === true;
	return {
		defaultBranch: data.default_branch ?? 'main',
		private: data.private === true,
		canPush,
		fullName: data.full_name ?? `${owner}/${repo}`,
		sizeKb: Number(data.size ?? 0)
	};
}

export interface RepoSummary {
	fullName: string;
	owner: string;
	name: string;
	defaultBranch: string;
	private: boolean;
	canPush: boolean;
	updatedAt: string;
}

/**
 * 列出该 Token 可访问的仓库（最近更新优先），供初始化向导直接选择。
 * 仅返回服务端处理后的摘要，Token 始终不离开服务端。
 */
export async function listRepositories(
	token: string
): Promise<{ repositories: RepoSummary[]; truncated: boolean }> {
	const response = await githubFetch(
		token,
		'/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member'
	);
	const data = await response.json();
	if (!Array.isArray(data)) {
		throw new AppError(502, 'GitHub 返回的仓库列表格式异常，请改用手动填写');
	}
	const repositories: RepoSummary[] = data.map((item) => {
		const ownerLogin = String(item.owner?.login ?? '');
		return {
			fullName: String(item.full_name ?? `${ownerLogin}/${item.name ?? ''}`),
			owner: ownerLogin,
			name: String(item.name ?? ''),
			defaultBranch: String(item.default_branch ?? 'main'),
			private: item.private === true,
			canPush: item.permissions?.push === true || item.permissions?.admin === true,
			updatedAt: String(item.updated_at ?? '')
		};
	});
	return { repositories, truncated: data.length >= 100 };
}

export interface RemoteFile {
	raw: string;
	sha: string;
}

/** 校验分支是否存在，避免初始化后所有读写都失败 */
export async function checkBranchExists(
	token: string,
	owner: string,
	repo: string,
	branch: string
): Promise<boolean> {
	try {
		await githubFetch(token, `${repoPath(owner, repo)}/branches/${encodeURIComponent(branch)}`);
		return true;
	} catch (err) {
		if (err instanceof GithubError && err.statusCode === 404) return false;
		throw err;
	}
}

function encodeContentPath(filePath: string): string {
	return filePath
		.split('/')
		.filter((segment) => segment.length > 0)
		.map((segment) => encodeURIComponent(segment))
		.join('/');
}

/** 读取仓库中的文本文件，不存在返回 null（大文件走 raw 媒体类型降级） */
export async function getFile(
	token: string,
	ref: RepoConfig,
	filePath: string
): Promise<RemoteFile | null> {
	const apiPath = `${repoPath(ref.owner, ref.repo)}/contents/${encodeContentPath(filePath)}?ref=${encodeURIComponent(ref.branch)}`;
	let response: Response;
	try {
		response = await githubFetch(token, apiPath);
	} catch (err) {
		if (err instanceof GithubError && err.statusCode === 404) return null;
		throw err;
	}
	const data = (await response.json()) as {
		type?: string;
		encoding?: string;
		content?: string;
		sha?: string;
	};
	if (!data || data.type !== 'file' || !data.sha) {
		return null;
	}
	if (data.content && data.encoding === 'base64') {
		return {
			raw: Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf-8'),
			sha: data.sha
		};
	}
	const rawResponse = await githubFetch(token, apiPath, { rawAccept: true });
	return { raw: await rawResponse.text(), sha: data.sha };
}

export interface PutResult {
	sha: string;
	commitSha: string;
}

/** 新增或更新文件（content 支持文本或二进制 Buffer，内部统一 base64） */
export async function putFile(
	token: string,
	ref: RepoConfig,
	filePath: string,
	content: string | Buffer,
	message: string,
	sha?: string | null
): Promise<PutResult> {
	const body: Record<string, unknown> = {
		message,
		content: Buffer.isBuffer(content) ? content.toString('base64') : Buffer.from(content, 'utf-8').toString('base64'),
		branch: ref.branch
	};
	if (sha) body.sha = sha;

	const response = await githubFetch(token, `${repoPath(ref.owner, ref.repo)}/contents/${encodeContentPath(filePath)}`, {
		method: 'PUT',
		body
	});
	const data = (await response.json()) as { content?: { sha?: string }; commit?: { sha?: string } };
	return { sha: data.content?.sha ?? '', commitSha: data.commit?.sha ?? '' };
}

/** 删除文件，必须先拿到文件当前 SHA */
export async function deleteFile(
	token: string,
	ref: RepoConfig,
	filePath: string,
	sha: string,
	message: string
): Promise<void> {
	await githubFetch(token, `${repoPath(ref.owner, ref.repo)}/contents/${encodeContentPath(filePath)}`, {
		method: 'DELETE',
		body: { message, sha, branch: ref.branch }
	});
}

export interface DirEntry {
	name: string;
	path: string;
	sha: string;
}

/** 列出目录内容，目录不存在返回空数组 */
export async function listDir(token: string, ref: RepoConfig, dirPath: string): Promise<DirEntry[]> {
	const apiPath = `${repoPath(ref.owner, ref.repo)}/contents/${encodeContentPath(dirPath)}?ref=${encodeURIComponent(ref.branch)}`;
	let response: Response;
	try {
		response = await githubFetch(token, apiPath);
	} catch (err) {
		if (err instanceof GithubError && err.statusCode === 404) return [];
		throw err;
	}
	const data = await response.json();
	if (!Array.isArray(data)) return [];
	return data
		.filter((item) => item && typeof item === 'object')
		.map((item) => ({
			name: String(item.name ?? ''),
			path: String(item.path ?? ''),
			sha: String(item.sha ?? '')
		}));
}

export function currentToken(): string {
	return getGithubToken();
}
