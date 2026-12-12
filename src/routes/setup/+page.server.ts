import { error } from '@sveltejs/kit';
import { DEFAULT_CDNS } from '$lib/server/config';
import { hasGithubToken } from '$lib/server/crypto';
import { isSetupTokenRequired } from '$lib/server/setup';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const { config } = locals;

	// 已初始化但 Token 缺失：进入「重新绑定 Token」修复模式，账号与仓库配置保持不变
	if (config.installed) {
		if (hasGithubToken()) {
			throw error(404, '初始化已完成，向导已永久关闭');
		}
		return {
			repair: true,
			requiresToken: isSetupTokenRequired(),
			repo: {
				owner: config.repo.owner,
				repo: config.repo.repo,
				branch: config.repo.branch
			},
			prefill: {
				owner: config.repo.owner,
				repo: config.repo.repo,
				branch: config.repo.branch,
				username: config.adminUsername,
				siteUrl: config.siteUrl
			},
			defaults: {
				maxSizeKB: config.maxSizeKB,
				sessionDays: config.sessionDays,
				imageRoute: config.imageRoute,
				cdns: config.cdns
			}
		};
	}

	return {
		repair: false,
		requiresToken: isSetupTokenRequired(),
		repo: null,
		prefill: {
			owner: '',
			repo: '',
			branch: 'main',
			username: 'admin',
			siteUrl: ''
		},
		defaults: {
			maxSizeKB: 3072,
			sessionDays: 7,
			imageRoute: '',
			cdns: DEFAULT_CDNS.map((item) => ({ ...item }))
		}
	};
};
