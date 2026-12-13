<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Toast from '$lib/components/Toast.svelte';
	import VersionCard from '$lib/components/VersionCard.svelte';
	import { createToasts } from '$lib/client/toast';
	import type { PageData } from './$types';

	export let data: PageData;

	const toasts = createToasts();

	let maxSizeKB = data.maxSizeKB;
	let sessionDays = data.sessionDays;
	let imageRoute = data.imageRoute;
	let siteUrl = data.siteUrl;
	let cdns = data.cdns.map((item) => ({ ...item }));
	let customName = '';
	let customUrl = '';
	let newToken = '';
	let bindingToken = false;
	let saving = false;
	let testing = false;
	let testResults: { url: string; ok: boolean }[] = [];
	let errorMessage = '';

	const templates = [
		{ name: 'jsDelivr', url: 'https://cdn.jsdelivr.net/gh/{owner}/{repo}@{branch}/' },
		{ name: 'Statically', url: 'https://cdn.statically.io/gh/{owner}/{repo}/{branch}/' },
		{ name: 'GitHub Raw', url: 'https://raw.githubusercontent.com/{owner}/{repo}/{branch}/' }
	];

	function move(index: number, direction: -1 | 1) {
		const target = index + direction;
		if (target < 0 || target >= cdns.length) return;
		const next = [...cdns];
		[next[index], next[target]] = [next[target], next[index]];
		cdns = next;
	}

	function addTemplate(item: { name: string; url: string }) {
		if (cdns.some((cdn) => cdn.url === item.url)) return;
		cdns = [...cdns, { ...item }];
	}

	function addCustom() {
		const url = customUrl.trim();
		if (!url) return;
		cdns = [...cdns, { name: customName.trim() || '自定义 CDN', url }];
		customName = '';
		customUrl = '';
	}

	function removeCdn(index: number) {
		cdns = cdns.filter((_, i) => i !== index);
	}

	async function rebindToken() {
		if (bindingToken) return;
		if (!newToken.trim()) {
			toasts.error('请填写 GitHub Token');
			return;
		}
		bindingToken = true;
		try {
			const response = await fetch('/api/settings/token', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ token: newToken.trim() })
			});
			const result = await response.json().catch(() => ({}));
			if (!response.ok) {
				toasts.error(result.error ?? '绑定失败');
				return;
			}
			newToken = '';
			toasts.ok(`Token 已加密保存（仓库 ${result.repository}）`);
			if (result.warning) toasts.error(result.warning);
			await invalidateAll();
		} catch (err) {
			toasts.error((err as Error).message);
		} finally {
			bindingToken = false;
		}
	}

	async function save() {
		if (saving) return;
		saving = true;
		errorMessage = '';
		try {
			const response = await fetch('/api/settings', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					maxSizeKB: Number(maxSizeKB),
					sessionDays: Number(sessionDays),
					imageRoute,
					siteUrl,
					cdns
				})
			});
			const result = await response.json().catch(() => ({}));
			if (!response.ok) {
				errorMessage = result.error ?? '保存失败';
				return;
			}
			toasts.ok('配置已保存（写入本地 data/config.json）');
			await invalidateAll();
		} catch (err) {
			errorMessage = (err as Error).message;
		} finally {
			saving = false;
		}
	}

	async function testCdn() {
		if (testing) return;
		if (!data.samplePath) {
			toasts.info('请先上传一张图片，才能用真实图片路径探测 CDN');
			return;
		}
		testing = true;
		testResults = [];
		try {
			const response = await fetch('/api/cdn/test', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ path: data.samplePath })
			});
			const result = await response.json().catch(() => ({}));
			if (!response.ok) {
				toasts.error(result.error ?? '探测失败');
				return;
			}
			testResults = result.results ?? [];
			const okCount = testResults.filter((item) => item.ok).length;
			toasts[okCount > 0 ? 'ok' : 'error'](
				okCount > 0 ? `${okCount}/${testResults.length} 个 CDN 可用` : '所有 CDN 均不可用'
			);
		} catch (err) {
			toasts.error((err as Error).message);
		} finally {
			testing = false;
		}
	}
</script>

<svelte:head>
	<title>设置 · 喵唔喵图床</title>
</svelte:head>

<div class="container page narrow">
	<div class="page-head">
		<div>
			<h1>设置</h1>
			<p class="sub">修改后立即生效，只写入本机 data/config.json，不会提交到仓库</p>
		</div>
		<button class="btn primary" on:click={save} disabled={saving}>
			{#if saving}<span class="spin"></span>{/if}
			保存配置
		</button>
	</div>

	{#if data.metaError}
		<div class="alert error mb">{data.metaError}</div>
	{/if}

	<section class="card section">
		<h2>管理员账户</h2>
		<div class="kv">
			<span>账号</span><strong class="mono">{data.adminUsername}</strong>
			<span>认证方式</span><strong>账号 + 密码（bcrypt 哈希存储）</strong>
		</div>
		<p class="hint">
			账号与密码在初始化时写入 config.json，为保证加密与仓库配置一致，暂不支持在设置页修改；如需更换请重新初始化。
		</p>
	</section>

	<section class="card section">
		<h2>仓库信息</h2>
		<div class="kv">
			<span>仓库</span><strong class="mono">{data.repo.owner}/{data.repo.repo}</strong>
			<span>分支</span><strong class="mono">{data.repo.branch}</strong>
			<span>GitHub Token</span><strong>{data.tokenSource}</strong>
			<span>元数据</span><strong class="mono">meta/images.json</strong>
		</div>
		<p class="hint">仓库信息属于初始化内容，如需更换请删除 data/ 目录后重新初始化。</p>
	</section>

	<section class="card section">
		<h2>GitHub 访问令牌</h2>
		<div class="kv">
			<span>当前来源</span><strong>{data.tokenSource}</strong>
		</div>
		<div class="field">
			<span class="label">重新绑定 Token</span>
			<input
				type="password"
				bind:value={newToken}
				placeholder="ghp_... 或 github_pat_..."
				autocomplete="off"
			/>
			<span class="hint">
				用于 Token 过期、轮换，或 data/ 目录丢失后恢复上传能力；校验通过后 AES-256-CBC 加密写入
				data/secret.json，不落盘明文、不返回前端。
			</span>
		</div>
		<button class="btn" on:click={rebindToken} disabled={bindingToken}>
			{#if bindingToken}<span class="spin"></span>{/if}
			校验并保存 Token
		</button>
	</section>

	<section class="card section">
		<h2>上传与访问</h2>
		<div class="grid-2">
			<div class="field">
				<span class="label">单文件上限（KB）</span>
				<input type="number" min="1" max="102400" bind:value={maxSizeKB} />
				<span class="hint">前端会拦截超限文件，服务端二次校验防止绕过。</span>
			</div>
			<div class="field">
				<span class="label">图片访问路由前缀</span>
				<input type="text" bind:value={imageRoute} placeholder={'留空即 /{file_path}'} />
				<span class="hint">修改后旧外链会失效，请谨慎调整。</span>
			</div>
		</div>
		<div class="grid-2">
			<div class="field">
				<span class="label">站点地址</span>
				<input type="text" bind:value={siteUrl} placeholder="留空自动使用当前域名" />
				<span class="hint">用于生成外链，例如 https://img.example.com</span>
			</div>
			<div class="field">
				<span class="label">会话有效期（天）</span>
				<input type="number" min="1" max="365" bind:value={sessionDays} />
				<span class="hint">仅影响之后签发的登录会话。</span>
			</div>
		</div>
	</section>

	<section class="card section">
		<div class="section-head">
			<h2>CDN 列表</h2>
			<button class="btn sm" on:click={testCdn} disabled={testing}>
				{#if testing}<span class="spin"></span>{/if}
				探测可用性
			</button>
		</div>
		<p class="hint mb-sm">
			按顺序探测（单节点 HEAD 800ms 超时，成功结果缓存 60s），命中第一个可用节点后 302 重定向。
		</p>

		<div class="cdn-list">
			{#each cdns as cdn, index}
				<div class="cdn-row">
					<div class="order">
						<button class="btn sm ghost" on:click={() => move(index, -1)} disabled={index === 0}>↑</button>
						<button
							class="btn sm ghost"
							on:click={() => move(index, 1)}
							disabled={index === cdns.length - 1}>↓</button
						>
					</div>
					<input type="text" bind:value={cdn.name} class="cdn-name" placeholder="名称" />
					<input type="text" bind:value={cdn.url} class="cdn-url" placeholder="https://..." />
					{#if testResults[index]}
						<span class="badge {testResults[index].ok ? 'ok' : 'danger'}">
							{testResults[index].ok ? '可用' : '不可用'}
						</span>
					{/if}
					<button class="btn sm danger" on:click={() => removeCdn(index)}>移除</button>
				</div>
			{/each}
		</div>

		<div class="templates">
			<span class="muted small">模板：</span>
			{#each templates as template}
				<button class="btn sm" on:click={() => addTemplate(template)}>+ {template.name}</button>
			{/each}
		</div>

		<div class="cdn-row custom">
			<input type="text" bind:value={customName} class="cdn-name" placeholder="自定义名称" />
			<input type="text" bind:value={customUrl} class="cdn-url" placeholder="https://your-cdn.com/" />
			<button class="btn sm" on:click={addCustom}>添加</button>
		</div>

		<p class="hint">占位符 {'{owner}'}、{'{repo}'}、{'{branch}'} 会自动替换为仓库信息。</p>
	</section>

	{#if errorMessage}
		<div class="alert error">{errorMessage}</div>
	{/if}

	<div class="footer-actions">
		<button class="btn primary" on:click={save} disabled={saving}>
			{#if saving}<span class="spin"></span>{/if}
			保存配置
		</button>
	</div>

	<VersionCard />
</div>

<Toast items={$toasts} onDismiss={toasts.dismiss} />

<style>
	.narrow {
		max-width: 860px;
	}

	.mb {
		margin-bottom: 14px;
	}

	.mb-sm {
		margin-bottom: 10px;
	}

	.section {
		padding: 18px 20px;
		margin-bottom: 14px;
	}

	.section h2 {
		font-size: 14.5px;
		margin-bottom: 12px;
	}

	.section-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 6px;
	}

	.section-head h2 {
		margin-bottom: 0;
	}

	.kv {
		display: grid;
		grid-template-columns: 110px 1fr;
		gap: 8px 14px;
		font-size: 13px;
		margin-bottom: 10px;
	}

	.kv span {
		color: var(--muted);
	}

	.kv strong {
		font-weight: 600;
		word-break: break-all;
	}

	.grid-2 {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 14px;
	}

	.small {
		font-size: 12px;
	}

	.cdn-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.cdn-row {
		display: grid;
		grid-template-columns: auto 120px 1fr auto auto;
		gap: 8px;
		align-items: center;
	}

	.cdn-row.custom {
		grid-template-columns: 120px 1fr auto;
		margin-top: 10px;
		padding-top: 10px;
		border-top: 1px dashed var(--line-strong);
	}

	.order {
		display: flex;
		gap: 2px;
	}

	.cdn-name,
	.cdn-url {
		padding: 7px 10px !important;
		font-size: 12.5px;
	}

	.cdn-url {
		font-family: var(--mono);
	}

	.templates {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
		margin-top: 12px;
	}

	.footer-actions {
		display: flex;
		justify-content: flex-end;
		padding: 6px 0 30px;
	}

	@media (max-width: 720px) {
		.grid-2 {
			grid-template-columns: 1fr;
		}

		.cdn-row {
			grid-template-columns: 1fr;
		}

		.cdn-row.custom {
			grid-template-columns: 1fr;
		}
	}
</style>
