import { json } from '@sveltejs/kit';
import { loadConfig, normalizeConfig, saveConfig } from '$lib/server/config';
import { validateSettingsInput } from '$lib/server/images';
import { toErrorResponse } from '$lib/server/errors';
import type { RequestHandler } from './$types';

/**
 * 保存在线修改的配置。
 * 只写入本地 data/config.json（Docker 数据卷），不提交到 GitHub 仓库，
 * 避免管理员凭据出现在公开的存储仓库里。
 */
export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
		const settings = validateSettingsInput({
			maxSizeKB: Number(body.maxSizeKB ?? 3072),
			sessionDays: Number(body.sessionDays ?? 7),
			imageRoute: String(body.imageRoute ?? ''),
			siteUrl: String(body.siteUrl ?? ''),
			cdns: Array.isArray(body.cdns) ? (body.cdns as { name: string; url: string }[]) : []
		});

		const current = loadConfig();
		const next = normalizeConfig({
			...current,
			maxSizeKB: settings.maxSizeKB,
			sessionDays: settings.sessionDays,
			imageRoute: settings.imageRoute,
			siteUrl: settings.siteUrl,
			cdns: settings.cdns
		});

		saveConfig(next);

		return json({ ok: true, config: next });
	} catch (err) {
		const { status, message } = toErrorResponse(err);
		return json({ error: message }, { status });
	}
};
