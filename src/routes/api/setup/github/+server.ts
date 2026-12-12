import { json } from '@sveltejs/kit';
import { checkBranchExists, checkRepoAccess } from '$lib/server/github';
import { assertSetupToken } from '$lib/server/setup';
import { AppError, toErrorResponse } from '$lib/server/errors';
import type { RequestHandler } from './$types';

/** 第 1 步：实时校验 GitHub Token 的读写权限 */
export const POST: RequestHandler = async ({ request }) => {
	try {
		assertSetupToken(request);
		const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
		const token = String(body.token ?? '').trim();
		const owner = String(body.owner ?? '').trim();
		const repo = String(body.repo ?? '').trim();
		const branch = String(body.branch ?? 'main').trim() || 'main';

		if (!token) throw new AppError(400, '请填写 GitHub Token');
		if (!owner) throw new AppError(400, '请填写仓库所有者');
		if (!repo) throw new AppError(400, '请填写仓库名称');

		const info = await checkRepoAccess(token, owner, repo);
		if (!info.canPush) {
			throw new AppError(403, 'Token 对该仓库没有写入权限（需要 Contents 读写权限）');
		}
		const branchExists = await checkBranchExists(token, owner, repo, branch);
		if (!branchExists) {
			throw new AppError(400, `分支 ${branch} 不存在，请检查分支名`);
		}

		return json({
			ok: true,
			repository: info.fullName,
			private: info.private,
			defaultBranch: info.defaultBranch,
			canPush: info.canPush
		});
	} catch (err) {
		const { status, message } = toErrorResponse(err);
		return json({ error: message }, { status });
	}
};
