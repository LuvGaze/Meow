import fs from 'node:fs';
import path from 'node:path';
import './env';

export const ROOT_DIR = process.cwd();
/** 数据目录可通过 DATA_DIR 环境变量指到仓库外，升级/重新部署时更安全 */
export const DATA_DIR = process.env.DATA_DIR
	? path.resolve(ROOT_DIR, process.env.DATA_DIR)
	: path.join(ROOT_DIR, 'data');
/**
 * 配置文件路径：默认放在数据目录内，保证运行时生成的配置（含管理员凭据）
 * 永远落在 data/ 下、不会污染仓库里被跟踪的文件；可通过 CONFIG_PATH 覆盖。
 */
export const CONFIG_PATH = process.env.CONFIG_PATH
	? path.resolve(ROOT_DIR, process.env.CONFIG_PATH)
	: path.join(DATA_DIR, 'config.json');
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

/** 读取配置文件（带 mtime 缓存，配置变更后自动失效） */
export function loadConfig(): AppConfig {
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
	ensureDataDir();
	const content = `${JSON.stringify(config, null, '\t')}\n`;
	const tmp = `${CONFIG_PATH}.tmp`;
	fs.writeFileSync(tmp, content, 'utf-8');
	fs.renameSync(tmp, CONFIG_PATH);
	cache = null;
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
