import { json } from '@sveltejs/kit';
import { restoreLatestBackup } from '$lib/server/meta';
import { toErrorResponse } from '$lib/server/errors';
import type { RequestHandler } from './$types';

/** 元数据解析失败时，回滚到最近一次备份 */
export const POST: RequestHandler = async () => {
	try {
		const result = await restoreLatestBackup();
		return json({ ok: true, file: result.file });
	} catch (err) {
		const { status, message } = toErrorResponse(err);
		return json({ error: message }, { status });
	}
};
