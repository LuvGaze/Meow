import { json } from '@sveltejs/kit';
import { retryDelete } from '$lib/server/images';
import { toErrorResponse } from '$lib/server/errors';
import type { RequestHandler } from './$types';

/** 一键重试：清理残留仓库文件并移除元数据记录 */
export const POST: RequestHandler = async ({ params, request }) => {
	try {
		const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
		const metaSha = body.metaSha === undefined || body.metaSha === '' ? null : String(body.metaSha);
		const result = await retryDelete(String(params.id), metaSha);
		return json({ ok: true, ...result });
	} catch (err) {
		const { status, message } = toErrorResponse(err);
		return json({ error: message }, { status });
	}
};
