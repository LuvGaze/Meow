import { error, json, redirect, type Handle } from '@sveltejs/kit';
import { IS_SERVERLESS, loadConfig, refreshConfig } from '$lib/server/config';
import { hasGithubToken } from '$lib/server/crypto';
import { hasValidSession } from '$lib/server/session';

const PUBLIC_APIS = new Set(['/api/auth/login', '/api/auth/logout']);
const PROTECTED_PAGES = ['/upload', '/gallery', '/settings'];

/** 只放行同源请求：CORS 仅自身域名可通过 */
function isSameOrigin(event: Parameters<Handle>[0]['event']): boolean {
	const origin = event.request.headers.get('origin');
	if (!origin) return true;
	try {
		const originUrl = new URL(origin);
		return originUrl.host === event.url.host;
	} catch {
		return false;
	}
}

export const handle: Handle = async ({ event, resolve }) => {
	// Serverless（Vercel）下配置以仓库 config.json 为准，这里按 60 秒缓存刷新；
	// Docker 等持久化环境直接读本地文件，行为不变。
	const config = IS_SERVERLESS ? await refreshConfig() : loadConfig();
	const { pathname } = event.url;
	event.locals.config = config;

	if (!isSameOrigin(event)) {
		return new Response('跨域请求被拒绝', { status: 403 });
	}

	const isSetupPage = pathname === '/setup' || pathname.startsWith('/setup/');
	const isSetupApi = pathname.startsWith('/api/setup');
	const isRepairApi = pathname === '/api/setup/repair';
	const isStaticAsset =
		pathname.startsWith('/_app/') ||
		pathname === '/favicon.svg' ||
		pathname === '/robots.txt';

	// 已完成初始化但取不到 GitHub Token（data/ 丢失、主密钥不匹配等）：
	// 只允许进入引导页重新绑定 Token，其余页面全部回到 /setup
	const needsRepair = config.installed && !hasGithubToken();

	// ---------- 初始化保护 ----------
	if (!config.installed) {
		if (!isSetupPage && !isSetupApi && !isStaticAsset) {
			if (pathname.startsWith('/api/')) {
				return json({ error: '系统尚未初始化，请先完成初始化向导' }, { status: 503 });
			}
			throw redirect(302, '/setup');
		}
	} else if (needsRepair) {
		// 允许整个初始化接口组（读仓库列表、校验连接、修复、重新初始化）
		if (!isSetupPage && !isSetupApi && !isStaticAsset) {
			if (pathname.startsWith('/api/')) {
				return json({ error: '尚未配置 GitHub Token，请先在引导页重新绑定' }, { status: 503 });
			}
			throw redirect(302, '/setup');
		}
	} else if (isSetupPage || isSetupApi) {
		if (pathname.startsWith('/api/')) {
			return json({ error: '系统已完成初始化，初始化向导已永久关闭' }, { status: 404 });
		}
		throw error(404, '初始化已完成，向导已永久关闭');
	}

	// ---------- 会话 ----------
	const loggedIn = hasValidSession(event.cookies, config.adminUsername);
	event.locals.session = loggedIn;

	const needsPageAuth = PROTECTED_PAGES.some(
		(page) => pathname === page || pathname.startsWith(`${page}/`)
	);
	if (needsPageAuth && !loggedIn) {
		const next = encodeURIComponent(pathname + event.url.search);
		throw redirect(303, `/login?next=${next}`);
	}

	if (
		pathname.startsWith('/api/') &&
		!PUBLIC_APIS.has(pathname) &&
		!isRepairApi &&
		!isSetupApi &&
		!loggedIn
	) {
		return json({ error: '未登录或会话已过期，请重新登录' }, { status: 401 });
	}

	const response = await resolve(event);
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('X-Frame-Options', 'SAMEORIGIN');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	if (!response.headers.has('Cache-Control') && !pathname.startsWith('/_app/')) {
		response.headers.set('Cache-Control', 'no-store');
	}
	return response;
};
