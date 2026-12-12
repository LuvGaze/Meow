import { readMeta, type ImageRecord } from '$lib/server/meta';
import { resolveCdnBase } from '$lib/server/cdn';
import { getRepoInfo } from '$lib/server/github';
import { computeStats } from '$lib/server/stats';
import { toPublicImage, type PublicImage } from '$lib/server/images';
import type { PageServerLoad } from './$types';

/** GitHub 仓库建议上限（用于展示占用比例） */
const REPO_QUOTA_MB = 2048;

export const load: PageServerLoad = async ({ locals, url }) => {
	let images: PublicImage[] = [];
	let records: ImageRecord[] = [];
	let metaSha: string | null = null;
	let metaError = '';

	try {
		const snapshot = await readMeta();
		metaSha = snapshot.sha;
		records = snapshot.data.images;
		images = [...records]
			.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
			.map(toPublicImage);
	} catch (err) {
		metaError = (err as Error).message;
	}

	// 仓库信息（可见性 + 体积）带 10 分钟缓存；失败不阻塞页面
	const info = await getRepoInfo(locals.config);
	const privateRepo = info ? info.private : null;
	const repoSizeKB = info ? info.sizeKb : null;

	// 只探测一次 CDN 前缀，前端直连 CDN 加载缩略图；私有仓库不必探测（CDN 必然不可用）
	let assetBase = '';
	const probe = privateRepo === false ? images.find((item) => item.status === 'ok') : undefined;
	if (probe) {
		try {
			assetBase = await resolveCdnBase(locals.config, probe.path);
		} catch {
			assetBase = '';
		}
	}

	return {
		images,
		metaSha,
		metaError,
		assetBase,
		privateRepo,
		repoSizeKB,
		repoQuotaMB: REPO_QUOTA_MB,
		stats: computeStats(records),
		imageRoute: locals.config.imageRoute,
		siteUrl: locals.config.siteUrl || url.origin.replace(/\/+$/, ''),
		maxSizeKB: locals.config.maxSizeKB
	};
};
