import { readMeta } from '$lib/server/meta';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const config = locals.config;

	let samplePath = '';
	let metaError = '';
	try {
		const snapshot = await readMeta();
		samplePath = snapshot.data.images.find((item) => item.status === 'ok')?.path ?? '';
	} catch (err) {
		metaError = (err as Error).message;
	}

	return {
		repo: config.repo,
		adminUsername: config.adminUsername,
		maxSizeKB: config.maxSizeKB,
		sessionDays: config.sessionDays,
		imageRoute: config.imageRoute,
		siteUrl: config.siteUrl,
		cdns: config.cdns,
		tokenSource: process.env.GITHUB_TOKEN ? '环境变量 GITHUB_TOKEN' : '加密文件 data/secret.json',
		samplePath,
		metaError
	};
};
