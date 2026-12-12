import { loadConfig } from '$lib/server/config';
import { resolveCdnUrl } from '$lib/server/cdn';
import type { RequestHandler } from './$types';

/**
 * 图片访问路由：/{file_path}（可通过配置改为 /{imageRoute}/{file_path}）
 * 遍历 CDN 列表，返回第一个可用节点的 302 重定向。
 */
const serve: RequestHandler = async ({ params, locals }) => {
	const config = locals.config ?? loadConfig();
	const prefix = config.imageRoute.replace(/^\/+|\/+$/g, '');
	let filePath = params.path ?? '';

	if (prefix) {
		if (filePath === prefix) {
			return new Response('Not Found', { status: 404 });
		}
		if (!filePath.startsWith(`${prefix}/`)) {
			return new Response('Not Found', { status: 404 });
		}
		filePath = filePath.slice(prefix.length + 1);
	}

	filePath = filePath.replace(/^\/+/, '');

	if (!filePath || filePath.includes('..') || filePath.includes('\\')) {
		return new Response('Not Found', { status: 404 });
	}

	const target = await resolveCdnUrl(config, filePath);
	if (!target) {
		return new Response('图片暂时不可用：所有 CDN 节点均探测失败', {
			status: 404,
			headers: { 'Content-Type': 'text/plain; charset=utf-8' }
		});
	}

	return new Response(null, {
		status: 302,
		headers: {
			Location: target,
			'Cache-Control': 'public, max-age=60'
		}
	});
};

export const GET = serve;
export const HEAD = serve;
