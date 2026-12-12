import { readMeta } from '$lib/server/meta';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	let metaSha: string | null = null;
	let metaError = '';
	try {
		const snapshot = await readMeta();
		metaSha = snapshot.sha;
	} catch (err) {
		metaError = (err as Error).message;
	}

	return {
		maxSizeKB: locals.config.maxSizeKB,
		imageRoute: locals.config.imageRoute,
		hintText: 'GitHub 单文件硬上限 100MB，超过 50MB 会警告并拖慢仓库；REST Contents API 走 base64，实际上传建议 ≤10240KB。大图请先压缩或转 WebP。',
		metaSha,
		metaError
	};
};
