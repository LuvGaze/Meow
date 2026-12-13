import crypto from 'node:crypto';

/** 公告正文所在位置（外部 Markdown），GitHub 链接会自动转成 jsDelivr CDN */
const DEFAULT_NOTICE_URL = 'https://github.com/LuvGaze/Image/blob/notice/NOTICE.md';
/** 同一实例内缓存 60 秒 */
const TTL = 60_000;
/** 单个文件大小上限 */
const MAX_BODY = 200_000;

export interface Notice {
	/** 正文 + 四个字段的摘要：内容不变时已读用户不会再被打扰 */
	digest: string;
	body: string;
	force: boolean;
	minReadSeconds: number;
	confirmText: string;
	/** 公告正文地址（已转换为 CDN 地址） */
	url: string;
}

let cache: { at: number; notice: Notice | null } | null = null;

/** 解析简易 frontmatter：文件首行 --- 之间的 key: value 键值对 */
function parseFrontmatter(raw: string): { meta: Record<string, string>; body: string } {
	const meta: Record<string, string> = {};
	const text = raw.replace(/^\uFEFF/, '');
	if (!/^---\r?\n/.test(text)) return { meta, body: text };

	const end = text.indexOf('\n---', 4);
	if (end < 0) return { meta, body: text };

	const head = text.slice(4, end);
	for (const line of head.split(/\r?\n/)) {
		const trimLine = line.trim();
		// 允许用 # 写注释（注释行不要带冒号）
		if (!trimLine || trimLine.startsWith('#')) continue;
		const index = line.indexOf(':');
		if (index <= 0) continue;
		const key = line.slice(0, index).trim().toLowerCase();
		let value = line.slice(index + 1).trim();
		if (
			(value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		}
		if (key) meta[key] = value;
	}

	const bodyStart = text.indexOf('\n', end + 1);
	return { meta, body: bodyStart >= 0 ? text.slice(bodyStart + 1).trim() : '' };
}

function toBool(value: string): boolean {
	return ['true', '1', 'yes', 'on'].includes(value.toLowerCase());
}

/** GitHub 链接统一转成 jsDelivr CDN 地址，其余 https 地址原样使用 */
function toCdnUrl(url: string): string {
	const blob = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/.exec(url);
	if (blob) return `https://cdn.jsdelivr.net/gh/${blob[1]}/${blob[2]}@${blob[3]}/${blob[4]}`;
	const raw = /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/.exec(url);
	if (raw) return `https://cdn.jsdelivr.net/gh/${raw[1]}/${raw[2]}@${raw[3]}/${raw[4]}`;
	return url;
}

/** 公告正文地址：默认写死在本文件，可用 NOTICE_URL 环境变量覆盖（改为自己的公告文件） */
export const NOTICE_URL = toCdnUrl((process.env.NOTICE_URL ?? DEFAULT_NOTICE_URL).trim());

async function fetchText(url: string): Promise<string> {
	if (!/^https:\/\//i.test(url)) throw new Error('公告地址必须是 https');
	const response = await fetch(encodeURI(url), {
		headers: { 'User-Agent': 'meow', Accept: 'text/markdown, text/plain, */*' },
		signal: AbortSignal.timeout(6000)
	});
	if (!response.ok) throw new Error(`${url} 返回 ${response.status}`);
	return (await response.text()).slice(0, MAX_BODY);
}

/**
 * 读取公告正文（公告.md），frontmatter 的
 * enabled / force / minReadSeconds / confirmText 四个字段均为必填。
 * digest 由「正文 + 四个字段」生成，内容不变时已读用户不会再次被弹窗。
 */
export async function loadNotice(): Promise<Notice | null> {
	if (cache && Date.now() - cache.at < TTL) return cache.notice;

	try {
		const { meta, body } = parseFrontmatter(await fetchText(NOTICE_URL));
		const missing = ['enabled', 'force', 'minreadseconds', 'confirmtext'].filter(
			(key) => meta[key] === undefined
		);
		if (missing.length > 0) {
			console.warn(`[notice] 公告缺少必填字段：${missing.join(', ')}，公告不展示`);
			cache = { at: Date.now(), notice: null };
			return null;
		}

		if (!toBool(meta.enabled) || !body.trim()) {
			cache = { at: Date.now(), notice: null };
			return null;
		}

		const force = toBool(meta.force);
		const minReadSeconds = Math.min(
			Math.max(Number.parseInt(meta.minreadseconds || '0', 10) || 0, 0),
			600
		);
		const confirmText = meta.confirmtext.trim();

		const digest = crypto
			.createHash('sha256')
			.update(`${body}\n${force}\n${minReadSeconds}\n${confirmText}`)
			.digest('hex')
			.slice(0, 16);

		const notice: Notice = {
			digest,
			body,
			force,
			minReadSeconds,
			confirmText,
			url: NOTICE_URL
		};
		cache = { at: Date.now(), notice };
		return notice;
	} catch (err) {
		console.warn(`[notice] 读取公告失败：${(err as Error).message}`);
		return cache?.notice ?? null;
	}
}
