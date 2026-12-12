import { json } from '@sveltejs/kit';
import bcrypt from 'bcryptjs';
import { DEFAULT_CDNS, loadConfig, saveConfig, type AppConfig } from '$lib/server/config';
import { saveGithubToken } from '$lib/server/crypto';
import { checkBranchExists, checkRepoAccess, getFile, putFile } from '$lib/server/github';
import { validateSettingsInput } from '$lib/server/images';
import { assertSetupToken } from '$lib/server/setup';
import { AppError, toErrorResponse } from '$lib/server/errors';
import type { RequestHandler } from './$types';

/** 第 4 步：写入配置、加密保存 Token、提交 config.json 到仓库，并关闭向导 */
export const POST: RequestHandler = async ({ request, url }) => {
	try {
		assertSetupToken(request);
		const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

		const token = String(body.token ?? '').trim();
		const owner = String(body.owner ?? '').trim();
		const repo = String(body.repo ?? '').trim();
		const branch = String(body.branch ?? 'main').trim() || 'main';
		const password = String(body.password ?? '');
		const confirmPassword = String(body.confirmPassword ?? '');
		const currentPassword = String(body.currentPassword ?? '');
		const username = String(body.username ?? 'admin').trim() || 'admin';

		const settings = validateSettingsInput({
			maxSizeKB: Number(body.maxSizeKB ?? 3072),
			sessionDays: Number(body.sessionDays ?? 7),
			imageRoute: String(body.imageRoute ?? ''),
			siteUrl: String(body.siteUrl ?? ''),
			cdns: Array.isArray(body.cdns) ? (body.cdns as { name: string; url: string }[]) : DEFAULT_CDNS
		});

		if (!token) throw new AppError(400, '请填写 GitHub Token');
		if (!owner || !repo) throw new AppError(400, '请填写完整的仓库信息');
		if (!/^[a-zA-Z0-9_.-]{2,32}$/.test(username)) {
			throw new AppError(400, '管理员账号名需为 2~32 位字母、数字、下划线、点或短横线');
		}
		if (password.length < 8) throw new AppError(400, '管理员密码至少 8 位');
		if (password !== confirmPassword) throw new AppError(400, '两次输入的密码不一致');
		if (settings.cdns.length === 0) throw new AppError(400, '至少配置一个 CDN 地址');

		// 已初始化站点（修复模式下的「重新配置」）必须验证原管理员密码，
		// 避免任何拿到向导入口的人用新配置接管实例
		const existing = loadConfig();
		if (existing.installed) {
			if (!existing.adminPasswordHash) {
				throw new AppError(400, '现有配置缺少管理员密码，请手动重置后再初始化');
			}
			const matched = currentPassword
				? await bcrypt.compare(currentPassword, existing.adminPasswordHash)
				: false;
			if (!matched) {
				throw new AppError(401, '当前管理员密码错误，无法重新初始化');
			}
		}

		// 落库前再校验一次 Token 权限，防止向导中途权限变化
		const info = await checkRepoAccess(token, owner, repo);
		if (!info.canPush) {
			throw new AppError(403, 'Token 对该仓库没有写入权限（需要 Contents 读写权限）');
		}
		if (!(await checkBranchExists(token, owner, repo, branch))) {
			throw new AppError(400, `分支 ${branch} 不存在，请检查分支名`);
		}

		const config: AppConfig = {
			installed: true,
			repo: { owner, repo, branch },
			maxSizeKB: settings.maxSizeKB,
			imageRoute: settings.imageRoute,
			siteUrl: settings.siteUrl || url.origin.replace(/\/+$/, ''),
			adminUsername: username,
			adminPasswordHash: await bcrypt.hash(password, 10),
			sessionDays: settings.sessionDays,
			cdns: settings.cdns
		};

		// 先提交到仓库：失败时向导不结束，避免出现「本地已初始化但仓库无配置」的分裂状态
		const remoteConfig = await getFile(token, { owner, repo, branch }, 'config.json');
		await putFile(
			token,
			{ owner, repo, branch },
			'config.json',
			`${JSON.stringify(config, null, '\t')}\n`,
			'chore: 初始化图床配置',
			remoteConfig?.sha ?? null
		);

		saveGithubToken(token);
		saveConfig(config);

		return json({ ok: true, repository: info.fullName, branch });
	} catch (err) {
		const { status, message } = toErrorResponse(err);
		return json({ error: message }, { status });
	}
};
