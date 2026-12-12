import crypto from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { getMasterKey } from './crypto';

export const SESSION_COOKIE = 'meow_session';

interface SessionPayload {
	sub: string;
	iat: number;
	exp: number;
}

function sign(value: string): string {
	return crypto.createHmac('sha256', getMasterKey()).update(value).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
	const bufA = Buffer.from(a);
	const bufB = Buffer.from(b);
	if (bufA.length !== bufB.length) return false;
	return crypto.timingSafeEqual(bufA, bufB);
}

/** 生成 HMAC 签名的会话令牌，密钥来自主密钥，前端无法伪造 */
export function createSessionToken(username: string, days: number): string {
	const now = Date.now();
	const payload: SessionPayload = {
		sub: username,
		iat: now,
		exp: now + Math.max(days, 1) * 24 * 60 * 60 * 1000
	};
	const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
	return `${body}.${sign(body)}`;
}

/** 校验签名与有效期；传入 expectedUsername 时同时校验身份（改名后旧会话自动失效） */
export function verifySessionToken(token: string | undefined, expectedUsername?: string): boolean {
	if (!token) return false;
	const [body, signature] = token.split('.');
	if (!body || !signature) return false;
	if (!safeEqual(signature, sign(body))) return false;
	try {
		const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8')) as SessionPayload;
		if (!payload.exp || payload.exp < Date.now()) return false;
		if (!payload.sub) return false;
		return expectedUsername ? payload.sub === expectedUsername : true;
	} catch {
		return false;
	}
}

export function setSessionCookie(
	cookies: Cookies,
	username: string,
	days: number,
	secure: boolean
): void {
	cookies.set(SESSION_COOKIE, createSessionToken(username, days), {
		path: '/',
		httpOnly: true,
		secure,
		sameSite: 'lax',
		maxAge: Math.max(days, 1) * 24 * 60 * 60
	});
}

export function clearSessionCookie(cookies: Cookies, secure: boolean): void {
	cookies.set(SESSION_COOKIE, '', {
		path: '/',
		httpOnly: true,
		secure,
		sameSite: 'lax',
		maxAge: 0
	});
}

export function hasValidSession(cookies: Cookies, username: string): boolean {
	return verifySessionToken(cookies.get(SESSION_COOKIE), username);
}

/** 判断当前请求是否为 HTTPS（兼容反向代理的 x-forwarded-proto） */
export function isSecureRequest(url: URL, headers: Headers): boolean {
	if (url.protocol === 'https:') return true;
	const forwarded = headers.get('x-forwarded-proto');
	if (!forwarded) return false;
	return forwarded.split(',')[0].trim().toLowerCase() === 'https';
}
