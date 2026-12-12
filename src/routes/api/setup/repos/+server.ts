import { json } from '@sveltejs/kit';
import { listRepositories } from '$lib/server/github';
import { assertSetupToken } from '$lib/server/setup';
import { AppError, toErrorResponse } from '$lib/server/errors';
import type { RequestHandler } from './$types';

/** 第 1 步辅助：用 Token 拉取可访问仓库列表，供向导直接选择 */
export const POST: RequestHandler = async ({ request }) => {
	try {
		assertSetupToken(request);
		const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
		const token = String(body.token ?? '').trim();
		if (!token) {
			throw new AppError(400, '请先粘贴 GitHub Token');
		}

		const result = await listRepositories(token);
		return json({
			repositories: result.repositories,
			truncated: result.truncated
		});
	} catch (err) {
		const { status, message } = toErrorResponse(err);
		return json({ error: message }, { status });
	}
};
