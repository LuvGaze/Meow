import { json } from '@sveltejs/kit';
import { clearSessionCookie, isSecureRequest } from '$lib/server/session';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies, url, request }) => {
	clearSessionCookie(cookies, isSecureRequest(url, request.headers));
	return json({ ok: true });
};
