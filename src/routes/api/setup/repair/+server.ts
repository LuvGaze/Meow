import { json } from '@sveltejs/kit';
import bcrypt from 'bcryptjs';
import { loadConfig } from '$lib/server/config';
import { hasGithubToken, saveGithubToken } from '$lib/server/crypto';
import { checkRepoAccess } from '$lib/server/github';
import { checkLock, clearFailures, recordFailure } from '$lib/server/ratelimit';
import { AppError, toErrorResponse } from '$lib/server/errors';
import type { RequestHandler } from './$types';

/**
 * 修复模式：已初始化但 data/secret.json 丢失 / 主密钥不匹配时，
 * 通过「管理员密码 + GitHub Token」重新绑定，不修改账号、仓库等配置。
 */
export const POST: RequestHandler = async ({ request, getClientAddress }) => {
	try {
		const config = loadConfig();
		if (!config.installed) {
			throw new AppError(503, '系统尚未初始化');
		}
		if (hasGithubToken()) {
			throw new AppError(404, 'GitHub Token 已配置，无需修复');
		}

		let ip = 'unknown';
		try {
			ip = getClientAddress();
		} catch {
			/* 取不到客户端地址时退化为统一桶 */
		}
		const lock = checkLock(ip);
		if (lock.locked) {
			throw new AppError(
				429,
				`尝试次数过多，请 ${Math.ceil(lock.retryAfterSeconds / 60)} 分钟后再试`
			);
		}

		const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
		const password = String(body.password ?? '');
		const token = String(body.token ?? '').trim();
		if (!password || !token) {
			throw new AppError(400, '请输入管理员密码与 GitHub Token');
		}

		const matched = config.adminPasswordHash
			? await bcrypt.compare(password, config.adminPasswordHash)
			: false;
		if (!matched) {
			recordFailure(ip);
			const state = checkLock(ip);
			throw new AppError(
				state.locked ? 429 : 401,
				state.locked ? '尝试次数过多，已锁定 10 分钟' : '管理员密码错误'
			);
		}

		const info = await checkRepoAccess(token, config.repo.owner, config.repo.repo);
		if (!info.canPush) {
			throw new AppError(403, '该 Token 对当前仓库没有写入权限（需要 Contents 读写）');
		}

		clearFailures(ip);
		saveGithubToken(token);
		return json({ ok: true, repository: info.fullName });
	} catch (err) {
		const { status, message } = toErrorResponse(err);
		return json({ error: message }, { status });
	}
};
