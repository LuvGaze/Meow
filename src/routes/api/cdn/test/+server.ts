import { json } from '@sveltejs/kit';
import { loadConfig } from '$lib/server/config';
import { buildCdnCandidates, probeMany } from '$lib/server/cdn';
import { toErrorResponse } from '$lib/server/errors';
import type { RequestHandler } from './$types';

/** 用一张真实图片路径探测全部 CDN 是否可用（HEAD，800ms 超时） */
export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
		const path = String(body.path ?? '').trim();
		if (!path) {
			return json({ error: '缺少用于探测的图片路径，请先上传一张图片' }, { status: 400 });
		}
		const config = loadConfig();
		const urls = buildCdnCandidates(config, path);
		const results = await probeMany(urls);
		return json({ results });
	} catch (err) {
		const { status, message } = toErrorResponse(err);
		return json({ error: message }, { status });
	}
};
