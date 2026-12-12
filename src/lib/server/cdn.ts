import type { AppConfig } from './config';

/**
 * CDN 解析策略：
 * - 单节点 HEAD 探测超时 800ms，多节点并发探测（按配置顺序取第一个可用）
 * - 探测成功的地址缓存 60s
 * - 一旦确定可用节点，记住该 CDN 前缀 5 分钟，后续图片直接拼接返回，不再逐个 HEAD
 *   （避免画廊里每张图都等待探测，导致整页卡顿）
 */
const PROBE_TIMEOUT_MS = 800;
const SUCCESS_TTL_MS = 60_000;
const PREFERRED_TTL_MS = 5 * 60_000;

interface Candidate {
	base: string;
	url: string;
}

const successCache = new Map<string, number>();
let preferred: { key: string; base: string; at: number } | null = null;

function expandTemplate(template: string, config: AppConfig): string {
	return template
		.replace(/\{owner\}/g, config.repo.owner)
		.replace(/\{repo\}/g, config.repo.repo)
		.replace(/\{branch\}/g, config.repo.branch);
}

function configKey(config: AppConfig): string {
	return `${config.repo.owner}/${config.repo.repo}@${config.repo.branch}|${config.cdns
		.map((item) => item.url)
		.join('|')}`;
}

function candidateList(config: AppConfig, filePath: string): Candidate[] {
	const clean = filePath.replace(/^\/+/, '');
	const list: Candidate[] = [];
	const seen = new Set<string>();
	for (const cdn of config.cdns) {
		const raw = expandTemplate(cdn.url, config).trim();
		if (!raw) continue;

		// 兼容两种模板写法：直接拼路径，或使用 {filePath}/{path} 占位符
		let base: string;
		let url: string;
		if (/\{filePath\}|\{path\}/i.test(raw)) {
			url = raw.replace(/\{filePath\}|\{path\}/gi, clean);
			base = clean && url.endsWith(clean) ? url.slice(0, url.length - clean.length) : '';
		} else {
			base = raw.endsWith('/') ? raw : `${raw}/`;
			url = `${base}${clean}`;
		}

		if (seen.has(url)) continue;
		seen.add(url);
		list.push({ base, url });
	}
	return list;
}

/** 按配置顺序生成候选 CDN 地址 */
export function buildCdnCandidates(config: AppConfig, filePath: string): string[] {
	return candidateList(config, filePath).map((item) => item.url);
}

export async function probeUrl(url: string): Promise<boolean> {
	const cached = successCache.get(url);
	if (cached && cached > Date.now()) return true;

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
	try {
		const response = await fetch(url, {
			method: 'HEAD',
			signal: controller.signal,
			cache: 'no-store'
		});
		if (response.ok) {
			successCache.set(url, Date.now() + SUCCESS_TTL_MS);
			return true;
		}
		return false;
	} catch {
		return false;
	} finally {
		clearTimeout(timer);
	}
}

/** 遍历 CDN 列表，返回第一个可用地址；全部不可用返回 null */
export async function resolveCdnUrl(config: AppConfig, filePath: string): Promise<string | null> {
	const clean = filePath.replace(/^\/+/, '');
	const key = configKey(config);

	if (preferred && preferred.key === key && Date.now() - preferred.at < PREFERRED_TTL_MS) {
		return `${preferred.base}${clean}`;
	}

	const list = candidateList(config, clean);
	const results = await Promise.all(
		list.map(async (candidate) => ({ candidate, ok: await probeUrl(candidate.url) }))
	);
	const hit = results.find((item) => item.ok);
	if (!hit) return null;

	// 只有能推导出稳定前缀的节点才做「首选缓存」，占位符模板无法推导时逐次探测
	if (hit.candidate.base) {
		preferred = { key, base: hit.candidate.base, at: Date.now() };
	}
	return hit.candidate.url;
}

/** 用一张真实图片探测出可用的 CDN 前缀（供画廊直连 CDN，避免逐图 302） */
export async function resolveCdnBase(config: AppConfig, probeFilePath: string): Promise<string> {
	const clean = probeFilePath.replace(/^\/+/, '');
	const url = await resolveCdnUrl(config, clean);
	if (!url || !url.endsWith(clean)) return '';
	return url.slice(0, url.length - clean.length);
}

/** 设置页/向导使用的批量探测（并发执行，避免串行等待） */
export async function probeMany(urls: string[]): Promise<{ url: string; ok: boolean }[]> {
	return Promise.all(
		urls.map(async (url) => ({
			url,
			ok: await probeUrl(url)
		}))
	);
}
