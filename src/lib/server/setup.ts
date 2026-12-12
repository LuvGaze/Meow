import crypto from 'node:crypto';
import { AppError } from './errors';

/** 是否启用了可选的一次性初始化令牌 */
export function isSetupTokenRequired(): boolean {
	return Boolean(process.env.SETUP_TOKEN && process.env.SETUP_TOKEN.trim());
}

/** 校验请求头中的初始化令牌 */
export function assertSetupToken(request: Request): void {
	const expected = process.env.SETUP_TOKEN?.trim();
	if (!expected) return;
	const provided = (request.headers.get('x-setup-token') ?? '').trim();
	const a = Buffer.from(provided);
	const b = Buffer.from(expected);
	if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
		throw new AppError(403, '初始化令牌不正确');
	}
}
