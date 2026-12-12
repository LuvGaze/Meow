import { json } from '@sveltejs/kit';
import {
	loadConfig,
	normalizeConfig,
	readConfigFileContent,
	saveConfig
} from '$lib/server/config';
import { currentToken, getFile, putFile } from '$lib/server/github';
import { validateSettingsInput } from '$lib/server/images';
import { toErrorResponse } from '$lib/server/errors';
import type { RequestHandler } from './$types';

/** 保存在线修改的非敏感配置，并自动 commit 回仓库 */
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

		// 本地先落盘：配置即时生效
		saveConfig(next);

		// 再提交回仓库，保证下次部署/其他环境一致
		let warning = '';
		try {
			const token = currentToken();
			const remote = await getFile(token, next.repo, 'config.json');
			await putFile(
				token,
				next.repo,
				'config.json',
				readConfigFileContent(),
				'chore: 更新图床配置',
				remote?.sha ?? null
			);
		} catch (err) {
			warning = `配置已在本地生效，但提交到仓库失败：${(err as Error).message}`;
		}

		return json({ ok: true, warning, config: next });
	} catch (err) {
		const { status, message } = toErrorResponse(err);
		return json({ error: message }, { status });
	}
};
