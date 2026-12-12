import { json } from '@sveltejs/kit';
import { loadConfig } from '$lib/server/config';
import { saveGithubToken } from '$lib/server/crypto';
import { checkRepoAccess } from '$lib/server/github';
import { AppError, toErrorResponse } from '$lib/server/errors';
import type { RequestHandler } from './$types';

/**
 * 重新绑定 GitHub Token：
 * data/ 丢失、Token 过期或轮换时无需重新初始化整个站点。
 * Token 校验通过后 AES-256-CBC 加密写入 data/secret.json，不返回前端。
 */
export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
		const token = String(body.token ?? '').trim();
		if (!token) {
			throw new AppError(400, '请填写 GitHub Token');
		}

		const config = loadConfig();
		const info = await checkRepoAccess(token, config.repo.owner, config.repo.repo);
		if (!info.canPush) {
			throw new AppError(403, '该 Token 对当前仓库没有写入权限（需要 Contents 读写权限）');
		}

		saveGithubToken(token);
		const envToken = process.env.GITHUB_TOKEN?.trim();
		return json({
			ok: true,
			repository: info.fullName,
			warning: envToken ? '当前已配置环境变量 GITHUB_TOKEN，环境变量优先，刚保存的令牌不会生效' : ''
		});
	} catch (err) {
		const { status, message } = toErrorResponse(err);
		return json({ error: message }, { status });
	}
};
