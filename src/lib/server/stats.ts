import type { ImageRecord } from './meta';

export interface TagStat {
	tag: string;
	count: number;
	bytes: number;
}

export interface MonthStat {
	month: string;
	count: number;
	bytes: number;
}

export interface ImageStats {
	count: number;
	okCount: number;
	inconsistentCount: number;
	deletingCount: number;
	totalBytes: number;
	averageBytes: number;
	largest: { path: string; size: number } | null;
	newest: { path: string; createdAt: string } | null;
	tags: TagStat[];
	months: MonthStat[];
}

/** 汇总图片数量、占用、异常、标签与按月分布，供画廊统计面板使用 */
export function computeStats(images: ImageRecord[]): ImageStats {
	const ok = images.filter((item) => item.status === 'ok');
	const totalBytes = ok.reduce((sum, item) => sum + (Number(item.size) || 0), 0);

	const tagMap = new Map<string, TagStat>();
	const monthMap = new Map<string, MonthStat>();
	let largest: ImageStats['largest'] = null;
	let newest: ImageStats['newest'] = null;

	for (const item of ok) {
		const bytes = Number(item.size) || 0;
		if (!largest || bytes > largest.size) {
			largest = { path: item.path, size: bytes };
		}
		if (!newest || item.createdAt > newest.createdAt) {
			newest = { path: item.path, createdAt: item.createdAt };
		}
		for (const tag of item.tags) {
			const current = tagMap.get(tag) ?? { tag, count: 0, bytes: 0 };
			current.count += 1;
			current.bytes += bytes;
			tagMap.set(tag, current);
		}
		const month = (item.createdAt || '').slice(0, 7) || '未知';
		const current = monthMap.get(month) ?? { month, count: 0, bytes: 0 };
		current.count += 1;
		current.bytes += bytes;
		monthMap.set(month, current);
	}

	return {
		count: images.length,
		okCount: ok.length,
		inconsistentCount: images.filter((item) => item.status === 'inconsistent').length,
		deletingCount: images.filter((item) => item.status === 'deleting').length,
		totalBytes,
		averageBytes: ok.length > 0 ? Math.round(totalBytes / ok.length) : 0,
		largest,
		newest,
		tags: [...tagMap.values()].sort((a, b) => b.count - a.count || b.bytes - a.bytes).slice(0, 12),
		months: [...monthMap.values()].sort((a, b) => (a.month < b.month ? 1 : -1))
	};
}
