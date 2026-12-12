import { json } from '@sveltejs/kit';
import bcrypt from 'bcryptjs';
import { loadConfig } from '$lib/server/config';
import { setSessionCookie, isSecureRequest } from '$lib/server/session';
import { checkLock, clearFailures, recordFailure } from '$lib/server/ratelimit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, cookies, getClientAddress, url }) => {
	const config = loadConfig();
	if (!config.installed) {
		return json({ error: '系统尚未初始化' }, { status: 503 });
	}

	let ip = 'unknown';
	try {
		ip = getClientAddress();
	} catch {
		/* 某些适配器取不到客户端地址时退化为统一桶 */
	}

	const lock = checkLock(ip);
	if (lock.locked) {
		const minutes = Math.ceil(lock.retryAfterSeconds / 60);
		return json(
			{ error: `登录失败次数过多，请 ${minutes} 分钟后再试` },
			{ status: 429, headers: { 'Retry-After': String(lock.retryAfterSeconds) } }
		);
	}

	const body = (await request.json().catch(() => ({}))) as { username?: string; password?: string };
	const username = String(body.username ?? '').trim();
	const password = String(body.password ?? '');
	if (!username || !password) {
		return json({ error: '请输入账号与密码' }, { status: 400 });
	}

	// 账号不匹配时也执行一次 bcrypt 比对，避免通过响应时间判断账号是否存在
	const matched = config.adminPasswordHash
		? await bcrypt.compare(password, config.adminPasswordHash)
		: false;
	const usernameMatched = username.toLowerCase() === config.adminUsername.toLowerCase();

	if (!matched || !usernameMatched) {
		recordFailure(ip);
		const state = checkLock(ip);
		if (state.locked) {
			return json(
				{ error: '登录失败次数过多，已锁定 10 分钟' },
				{ status: 429, headers: { 'Retry-After': String(state.retryAfterSeconds) } }
			);
		}
		return json(
			{ error: `账号或密码错误，还可尝试 ${state.remainingAttempts} 次` },
			{ status: 401 }
		);
	}

	clearFailures(ip);
	setSessionCookie(cookies, config.adminUsername, config.sessionDays, isSecureRequest(url, request.headers));
	return json({ ok: true });
};
