import { json } from '@sveltejs/kit';
import { APP_VERSION } from '$lib/version';
import type { RequestHandler } from './$types';

/** 上游仓库（用于检查最新 Release），可用 UPDATE_REPO 环境变量覆盖 */
const REPO = (process.env.UPDATE_REPO ?? 'LuvGaze/Meow').trim();
/** 自动检查最短间隔：1440 分钟内复用上次结果 */
const TTL = 1440 * 60_000;

export interface VersionInfo {
	/** 当前运行版本（src/lib/version.ts） */
	current: string;
	/** 最新 Release 版本，取不到时为空 */
	latest: string;
	hasUpdate: boolean;
	publishedAt: string;
	url: string;
	/** 本次检查时间 */
	checkedAt: string;
	repo: string;
	error?: string;
}

let cache: { at: number; info: VersionInfo } | null = null;
let lastCheckedAt = '';

function parse(version: string): number[] {
	const clean = version.trim().replace(/^v/i, '');
	return clean.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
}

/** 比较语义化版本：a > b 返回 1 */
function compare(a: string, b: string): number {
	const left = parse(a);
	const right = parse(b);
	for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
		const diff = (left[i] ?? 0) - (right[i] ?? 0);
		if (diff !== 0) return diff > 0 ? 1 : -1;
	}
	return 0;
}

/** GET /api/version?force=1：返回当前版本并检查 GitHub 最新发布 */
export const GET: RequestHandler = async ({ url }) => {
	const force = url.searchParams.get('force') === '1';
	if (!force && cache && Date.now() - cache.at < TTL) {
		return json({ ...cache.info, checkedAt: lastCheckedAt || cache.info.checkedAt });
	}

	const headers: Record<string, string> = {
		Accept: 'application/vnd.github+json',
		'User-Agent': 'meow'
	};
	const token = (process.env.GITHUB_TOKEN ?? '').trim();
	if (token) headers.Authorization = `Bearer ${token}`;

	let info: VersionInfo = {
		current: APP_VERSION,
		latest: '',
		hasUpdate: false,
		publishedAt: '',
		url: '',
		checkedAt: new Date().toISOString(),
		repo: REPO
	};

	try {
		const response = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
			headers,
			signal: AbortSignal.timeout(5000)
		});
		if (response.ok) {
			const data = (await response.json()) as Record<string, unknown>;
			const latest = String(data.tag_name ?? '').replace(/^v/i, '');
			info = {
				...info,
				latest,
				hasUpdate: latest ? compare(latest, APP_VERSION) > 0 : false,
				publishedAt: String(data.published_at ?? ''),
				url: String(data.html_url ?? '')
			};
		} else if (response.status === 404) {
			info.error = '上游仓库还没有发布任何 Release';
		} else {
			info.error = `GitHub 返回 ${response.status}`;
		}
	} catch (err) {
		info.error = `检查更新失败：${(err as Error).message}`;
	}

	lastCheckedAt = info.checkedAt;
	cache = { at: Date.now(), info };
	return json(info);
};
