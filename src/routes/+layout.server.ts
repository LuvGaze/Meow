import { loadNotice } from '$lib/server/notice';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	return {
		session: locals.session,
		installed: locals.config.installed,
		// 公告只对已登录用户展示；读取失败时返回 null，不影响页面
		notice: locals.session ? await loadNotice() : null
	};
};
