import fs from 'node:fs';
import path from 'node:path';
import './env';

/** 是否运行在 Vercel 等 Serverless 环境：文件系统只读，仅 /tmp 可写 */
export const IS_SERVERLESS = Boolean(process.env.VERCEL);

export const ROOT_DIR = process.cwd();
/** 配置文件路径，可通过 CONFIG_PATH 指到数据卷内（Docker 部署） */
export const CONFIG_PATH = process.env.CONFIG_PATH
	? path.resolve(ROOT_DIR, process.env.CONFIG_PATH)
	: path.join(ROOT_DIR, 'config.json');
/**
 * 数据目录可通过 DATA_DIR 环境变量指到仓库外，升级/重新部署时更安全；
 * Serverless 环境下仓库目录只读，默认落到可写的 /tmp。
 */
export const DATA_DIR = process.env.DATA_DIR
	? path.resolve(ROOT_DIR, process.env.DATA_DIR)
	: IS_SERVERLESS
		? path.join('/tmp', 'meow')
		: path.join(ROOT_DIR, 'data');
export const SECRET_PATH = path.join(DATA_DIR, 'secret.json');
export const MASTER_KEY_PATH = path.join(DATA_DIR, 'master.key');

export interface CdnEntry {
	name: string;
	url: string;
}

export interface RepoConfig {
	owner: string;
	repo: string;
	branch: string;
}

export interface AppConfig {
	/** 是否已完成初始化；false 时全站强制跳转 /setup */
	installed: boolean;
	repo: RepoConfig;
	/** 单文件上传上限（KB） */
	maxSizeKB: number;
	/** 图片访问路由前缀，空字符串表示根路径 /{file_path} */
	imageRoute: string;
	/** 生成外链使用的站点地址，留空则使用当前请求域名 */
	siteUrl: string;
	/** 管理员账号名，默认 admin；后续扩展他人权限时作为身份标识 */
	adminUsername: string;
	/** 管理员密码 bcrypt 哈希，不保存明文 */
	adminPasswordHash: string;
	/** 会话有效期（天） */
	sessionDays: number;
	cdns: CdnEntry[];
}

export const DEFAULT_CDNS: CdnEntry[] = [
	{ name: 'jsDelivr', url: 'https://cdn.jsdelivr.net/gh/{owner}/{repo}@{branch}/' },
	{ name: 'Statically', url: 'https://cdn.statically.io/gh/{owner}/{repo}/{branch}/' },
	{ name: 'GitHub Raw', url: 'https://raw.githubusercontent.com/{owner}/{repo}/{branch}/' },
	{ name: 'jsdmirror', url: 'https://cdn.jsdmirror.com/gh/{owner}/{repo}@{branch}/{filePath}' },
	{ name: 'GH Proxy', url: 'https://ghproxy.net/https://raw.githubusercontent.com/{owner}/{repo}/{branch}/{filePath}',
	}
];

function str(value: unknown, fallback = ''): string {
	return typeof value === 'string' ? value : fallback;
}

function num(value: unknown, fallback: number): number {
	const n = typeof value === 'number' ? value : Number(value);
	return Number.isFinite(n) ? n : fallback;
}

export function normalizeConfig(raw: unknown): AppConfig {
	const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const repoRaw = (source.repo && typeof source.repo === 'object' ? source.repo : {}) as Record<
		string,
		unknown
	>;
	const cdnsRaw = Array.isArray(source.cdns) ? source.cdns : null;

	const cdns: CdnEntry[] = cdnsRaw
		? cdnsRaw
				.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
				.map((item) => ({ name: str(item.name, 'CDN'), url: str(item.url) }))
				.filter((item) => item.url.length > 0)
		: DEFAULT_CDNS.map((item) => ({ ...item }));

	return {
		installed: source.installed === true,
		repo: {
			owner: str(repoRaw.owner),
			repo: str(repoRaw.repo),
			branch: str(repoRaw.branch, 'main') || 'main'
		},
		maxSizeKB: Math.min(Math.max(num(source.maxSizeKB, 3072), 1), 102400),
		imageRoute: str(source.imageRoute).replace(/^\/+|\/+$/g, ''),
		siteUrl: str(source.siteUrl).replace(/\/+$/, ''),
		adminUsername: str(source.adminUsername, 'admin').trim() || 'admin',
		adminPasswordHash: str(source.adminPasswordHash),
		sessionDays: Math.min(Math.max(num(source.sessionDays, 7), 1), 365),
		cdns
	};
}

interface ConfigCache {
	config: AppConfig;
	mtimeMs: number;
}

let cache: ConfigCache | null = null;

/** Serverless 下配置以仓库 config.json 为准，这里保存最近一次读到的结果 */
let runtimeConfig: AppConfig | null = null;
let runtimeConfigAt = 0;
/** 上次尝试读取仓库配置的时间，避免网络异常时每个请求都重试 */
let lastAttemptAt = 0;
const REMOTE_TTL_MS = 60_000;
const RETRY_INTERVAL_MS = 10_000;

/** 读取当前生效配置：Serverless 用内存副本，其余直接读本地 config.json */
export function loadConfig(): AppConfig {
	if (runtimeConfig) return runtimeConfig;
	try {
		const stat = fs.statSync(CONFIG_PATH);
		if (cache && cache.mtimeMs === stat.mtimeMs) {
			return cache.config;
		}
		const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
		const config = normalizeConfig(parsed);
		cache = { config, mtimeMs: stat.mtimeMs };
		return config;
	} catch {
		const config = normalizeConfig({});
		cache = null;
		return config;
	}
}

/** 原子写入 config.json，保证读取方不会读到半截内容 */
export function saveConfig(config: AppConfig): void {
	if (IS_SERVERLESS) {
		// 只读文件系统：仅内存生效，持久化由调用方提交 config.json 到仓库完成
		runtimeConfig = config;
		runtimeConfigAt = Date.now();
		cache = null;
		return;
	}
	const content = `${JSON.stringify(config, null, '\t')}\n`;
	const tmp = `${CONFIG_PATH}.tmp`;
	fs.writeFileSync(tmp, content, 'utf-8');
	fs.renameSync(tmp, CONFIG_PATH);
	cache = null;
}

export function readConfigFileContent(): string {
	if (IS_SERVERLESS) {
		return `${JSON.stringify(loadConfig(), null, '\t')}\n`;
	}
	try {
		return fs.readFileSync(CONFIG_PATH, 'utf-8');
	} catch {
		return `${JSON.stringify(normalizeConfig({}), null, '\t')}\n`;
	}
}

/** 解析 GITHUB_REPO=owner/repo（可选 GITHUB_BRANCH）形式的仓库坐标 */
function repoFromEnv(): RepoConfig | null {
	const raw = (process.env.GITHUB_REPO ?? '').trim();
	const index = raw.indexOf('/');
	if (index <= 0) return null;
	const owner = raw.slice(0, index).trim();
	const repo = raw.slice(index + 1).trim();
	if (!owner || !repo) return null;
	return { owner, repo, branch: (process.env.GITHUB_BRANCH ?? '').trim() || 'main' };
}

async function fetchRemoteConfig(repo: RepoConfig): Promise<AppConfig | null> {
	const token = (process.env.GITHUB_TOKEN ?? '').trim();
	if (!token || !repo.owner || !repo.repo) return null;

	const url = new URL(`https://api.github.com/repos/${repo.owner}/${repo.repo}/contents/config.json`);
	url.searchParams.set('ref', repo.branch);
	const response = await fetch(url, {
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: 'application/vnd.github.raw+json',
			'X-GitHub-Api-Version': '2022-11-28'
		},
		signal: AbortSignal.timeout(4000)
	});
	if (!response.ok) return null;

	const config = normalizeConfig(JSON.parse(await response.text()));
	// 环境变量显式指定仓库时，以环境变量为准
	const envRepo = repoFromEnv();
	if (envRepo) config.repo = envRepo;
	return config;
}

/**
 * Serverless 每次冷启动都是全新文件系统，配置以仓库 config.json 为准（60 秒缓存）；
 * Docker 等持久化环境直接读本地文件，行为不变。
 */
export async function refreshConfig(): Promise<AppConfig> {
	if (!IS_SERVERLESS) return loadConfig();
	if (runtimeConfig && Date.now() - runtimeConfigAt < REMOTE_TTL_MS) return runtimeConfig;
	if (Date.now() - lastAttemptAt < RETRY_INTERVAL_MS) return runtimeConfig ?? loadConfig();
	lastAttemptAt = Date.now();

	const local = loadConfig();
	try {
		const remote = await fetchRemoteConfig(repoFromEnv() ?? local.repo);
		if (remote) {
			runtimeConfig = remote;
			runtimeConfigAt = Date.now();
			return remote;
		}
	} catch (err) {
		console.warn(`[config] 读取仓库配置失败，使用内存配置：${(err as Error).message}`);
	}
	return runtimeConfig ?? local;
}

/** 确保 data 目录存在并收紧权限（Windows 上 chmod 会被忽略，忽略即可） */
export function ensureDataDir(): void {
	fs.mkdirSync(DATA_DIR, { recursive: true });
	try {
		fs.chmodSync(DATA_DIR, 0o700);
	} catch {
		/* 部分平台不支持 chmod */
	}
}
