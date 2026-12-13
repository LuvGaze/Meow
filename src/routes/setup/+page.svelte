<script lang="ts">
	import { goto } from '$app/navigation';
	import type { PageData } from './$types';

	export let data: PageData;

	const steps = [
		{ title: '连接仓库', desc: 'GitHub 仓库与访问令牌' },
		{ title: '安全设置', desc: '管理员密码与登录会话' },
		{ title: '上传与 CDN', desc: '大小上限与加速节点' },
		{ title: '完成', desc: '写入配置并结束向导' }
	];

	let step = 1;
	/** 修复模式下的两个入口：只补 Token，或走完整向导（可更换仓库/账号） */
	let mode: 'repair' | 'full' = 'repair';

	function startFullSetup() {
		repairError = '';
		if (data.repair && !repairPassword) {
			repairError = '请先在上方填写当前管理员密码，再进入重新配置';
			return;
		}
		step = 1;
		mode = 'full';
	}

	// 第 1 步（修复模式下预填现有配置，便于只换 Token 或重新初始化时少填几项）
	let setupToken = '';
	let owner = data.prefill.owner;
	let repoName = data.prefill.repo;
	let branch = data.prefill.branch;
	let githubToken = '';
	let verifying = false;
	let verifyError = '';
	let verifyOk = '';
	let verified = false;

	interface RepoSummary {
		fullName: string;
		owner: string;
		name: string;
		defaultBranch: string;
		private: boolean;
		canPush: boolean;
		updatedAt: string;
	}

	let loadingRepos = false;
	let repoList: RepoSummary[] = [];
	let repoListError = '';
	let repoTruncated = false;
	let repoFilter = '';
	let selectedRepoName = '';

	$: filteredRepos = repoFilter.trim()
		? repoList.filter((item) => item.fullName.toLowerCase().includes(repoFilter.trim().toLowerCase()))
		: repoList;

	// 第 2 步
	let username = data.prefill.username;
	let password = '';
	let confirmPassword = '';
	let sessionDays = data.defaults.sessionDays;

	// 第 3 步
	let maxSizeKB = data.defaults.maxSizeKB;
	let imageRoute = data.defaults.imageRoute;
	let siteUrl = data.prefill.siteUrl;
	let cdns = data.defaults.cdns.map((item) => ({ ...item }));
	let customName = '';
	let customUrl = '';

	// 第 4 步
	let finishing = false;
	let finishError = '';

	const templates = [
		{ name: 'jsDelivr', url: 'https://cdn.jsdelivr.net/gh/{owner}/{repo}@{branch}/' },
		{ name: 'Statically', url: 'https://cdn.statically.io/gh/{owner}/{repo}/{branch}/' },
		{ name: 'GitHub Raw', url: 'https://raw.githubusercontent.com/{owner}/{repo}/{branch}/' }
	];

	function invalidateVerify() {
		verified = false;
		verifyOk = '';
	}

	/** Token 变化后清空已拉取的列表，避免用到旧 Token 的仓库信息 */
	function handleTokenInput() {
		invalidateVerify();
		repoList = [];
		repoListError = '';
		repoTruncated = false;
		selectedRepoName = '';
	}

	async function loadRepos() {
		if (loadingRepos) return;
		repoListError = '';
		if (!githubToken.trim()) {
			repoListError = '请先粘贴 GitHub Token';
			return;
		}
		if (data.requiresToken && !setupToken.trim()) {
			repoListError = '请填写初始化令牌';
			return;
		}
		loadingRepos = true;
		try {
			const response = await fetch('/api/setup/repos', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'x-setup-token': setupToken },
				body: JSON.stringify({ token: githubToken.trim() })
			});
			const result = await response.json().catch(() => ({}));
			if (!response.ok) {
				repoListError = `${result.error ?? '读取仓库列表失败'}，可直接手动填写下方信息`;
				return;
			}
			repoList = result.repositories ?? [];
			repoTruncated = Boolean(result.truncated);
			if (repoList.length === 0) {
				repoListError = '该 Token 下没有可访问的仓库，请检查 Token 权限或手动填写';
			}
		} catch (err) {
			repoListError = `${(err as Error).message}，可直接手动填写下方信息`;
		} finally {
			loadingRepos = false;
		}
	}

	function selectRepo(item: RepoSummary) {
		owner = item.owner;
		repoName = item.name;
		branch = item.defaultBranch;
		selectedRepoName = item.fullName;
		invalidateVerify();
	}

	async function verifyGithub() {
		if (verifying) return;
		verifyError = '';
		verifyOk = '';
		if (!owner.trim() || !repoName.trim()) {
			verifyError = '请填写仓库所有者与仓库名称';
			return;
		}
		if (!githubToken.trim()) {
			verifyError = '请粘贴 GitHub Token';
			return;
		}
		if (data.requiresToken && !setupToken.trim()) {
			verifyError = '请填写初始化令牌';
			return;
		}
		verifying = true;
		try {
			const response = await fetch('/api/setup/github', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'x-setup-token': setupToken },
				body: JSON.stringify({
					owner: owner.trim(),
					repo: repoName.trim(),
					branch: branch.trim() || 'main',
					token: githubToken.trim()
				})
			});
			const result = await response.json().catch(() => ({}));
			if (!response.ok) {
				verifyError = result.error ?? '校验失败';
				return;
			}
			verified = true;
			verifyOk = `连接成功：${result.repository}（${result.private ? '私有仓库' : '公开仓库'}，默认分支 ${result.defaultBranch}）`;
		} catch (err) {
			verifyError = (err as Error).message;
		} finally {
			verifying = false;
		}
	}

	function stepError(current: number): string {
		if (current === 1) {
			if (!owner.trim() || !repoName.trim()) return '请填写仓库所有者与仓库名称';
			if (!branch.trim()) return '请填写分支名';
			if (!githubToken.trim()) return '请粘贴 GitHub Token';
			if (data.requiresToken && !setupToken.trim()) return '请填写初始化令牌';
			if (!verified) return '请先点击「校验连接」并确保校验通过';
		}
		if (current === 2) {
			if (!/^[a-zA-Z0-9_.-]{2,32}$/.test(username.trim()))
				return '管理员账号名需为 2~32 位字母、数字、下划线、点或短横线';
			if (password.length < 8) return '管理员密码至少 8 位';
			if (password !== confirmPassword) return '两次输入的密码不一致';
			if (!Number.isFinite(sessionDays) || sessionDays < 1 || sessionDays > 365)
				return '会话有效期需在 1 ~ 365 天之间';
		}
		if (current === 3) {
			if (!Number.isFinite(maxSizeKB) || maxSizeKB < 1 || maxSizeKB > 102400)
				return '上传上限需在 1 ~ 102400 KB 之间';
			if (/[<>:"|?*\\\s]/.test(imageRoute)) return '图片路由只能包含字母、数字、- 和 /';
			if (cdns.length === 0) return '至少保留一个 CDN 地址';
			for (const cdn of cdns) {
				if (!/^https?:\/\/[^\s]+$/i.test(cdn.url)) return `CDN 地址不合法：${cdn.url || '（空）'}`;
			}
		}
		return '';
	}

	let transitionError = '';

	function next() {
		const message = stepError(step);
		if (message) {
			transitionError = message;
			return;
		}
		transitionError = '';
		step = Math.min(step + 1, 4);
	}

	function prev() {
		transitionError = '';
		step = Math.max(step - 1, 1);
	}

	function addTemplate(item: { name: string; url: string }) {
		if (cdns.some((cdn) => cdn.url === item.url)) return;
		cdns = [...cdns, { ...item }];
	}

	function addCustom() {
		const name = customName.trim() || '自定义 CDN';
		const url = customUrl.trim();
		if (!url) return;
		cdns = [...cdns, { name, url }];
		customName = '';
		customUrl = '';
	}

	function removeCdn(index: number) {
		cdns = cdns.filter((_, i) => i !== index);
	}

	// 修复模式：重新绑定丢失的 GitHub Token
	let repairPassword = '';
	let repairToken = '';
	let repairing = false;
	let repairError = '';

	async function repair() {
		if (repairing) return;
		repairError = '';
		if (!repairPassword || !repairToken.trim()) {
			repairError = '请输入管理员密码与 GitHub Token';
			return;
		}
		repairing = true;
		try {
			const response = await fetch('/api/setup/repair', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ password: repairPassword, token: repairToken.trim() })
			});
			const result = await response.json().catch(() => ({}));
			if (!response.ok) {
				repairError = result.error ?? '绑定失败';
				return;
			}
			await goto('/login', { invalidateAll: true });
		} catch (err) {
			repairError = (err as Error).message;
		} finally {
			repairing = false;
		}
	}

	async function finish() {		if (finishing) return;
		for (const index of [1, 2, 3]) {
			const message = stepError(index);
			if (message) {
				step = index;
				transitionError = message;
				return;
			}
		}
		finishing = true;
		finishError = '';
		try {
			const response = await fetch('/api/setup/finish', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'x-setup-token': setupToken },
				body: JSON.stringify({
					token: githubToken.trim(),
					owner: owner.trim(),
					repo: repoName.trim(),
					branch: branch.trim() || 'main',
					username: username.trim() || 'admin',
					password,
					confirmPassword,
					currentPassword: repairPassword,
					sessionDays: Number(sessionDays),
					maxSizeKB: Number(maxSizeKB),
					imageRoute,
					siteUrl,
					cdns
				})
			});
			const result = await response.json().catch(() => ({}));
			if (!response.ok) {
				finishError = result.error ?? '初始化失败';
				return;
			}
			await goto('/login', { invalidateAll: true });
		} catch (err) {
			finishError = (err as Error).message;
		} finally {
			finishing = false;
		}
	}
</script>

<svelte:head>
	<title>{data.repair ? '恢复访问令牌' : '初始化向导'} · 喵唔喵图床</title>
</svelte:head>

<div class="setup-page">
	{#if data.repair && mode === 'repair'}
		<div class="setup-card card repair">
			<header class="head">
				<div class="brand">
					<span class="logo">
						<svg viewBox="0 0 64 64" aria-hidden="true">
							<rect x="2" y="2" width="60" height="60" rx="18" fill="currentColor" opacity="0.14" />
							<path
								d="M32 18v20m0 0l-6-6m6 6l6-6"
								fill="none"
								stroke="currentColor"
								stroke-width="3.2"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						</svg>
					</span>
					<div>
						<h1>需要重新绑定 GitHub Token</h1>
						<p class="muted">服务器上找不到可用的访问令牌，图床暂不可用</p>
					</div>
				</div>
			</header>

			<div class="body">
				<div class="alert warn">
					可能原因：`data/secret.json` 被删除、更换了服务器，或 `data/master.key` 与密文不匹配。
					重新绑定不会修改账号、密码与仓库配置。
				</div>

				<div class="kv">
					<span>目标仓库</span>
					<strong class="mono">
						{data.repo?.owner}/{data.repo?.repo}@{data.repo?.branch}
					</strong>
				</div>

				<div class="field">
					<span class="label">管理员密码</span>
					<input
						type="password"
						bind:value={repairPassword}
						placeholder="用于确认是你本人操作"
						autocomplete="current-password"
					/>
				</div>

				<div class="field">
					<span class="label">GitHub Token</span>
					<input
						type="password"
						bind:value={repairToken}
						placeholder="ghp_... 或 github_pat_..."
						autocomplete="off"
					/>
					<span class="hint">
						需要该仓库 Contents 的读写权限；校验通过后 AES-256-CBC 加密写入 data/secret.json。
					</span>
				</div>

				{#if repairError}
					<div class="alert error">{repairError}</div>
				{/if}

				<button class="btn primary block" on:click={repair} disabled={repairing}>
					{#if repairing}<span class="spin"></span>{/if}
					验证并恢复
				</button>

				<div class="divider"><span>或者</span></div>

				<button class="btn block" on:click={startFullSetup}>重新配置（可更换仓库 / 账号）</button>
				<p class="hint center">
					需先填写上方管理员密码；进入完整四步向导后，仓库、CDN 等会按现有配置预填，完成后会覆盖
					config.json、重置管理员密码，并提交到所选仓库。
				</p>
			</div>
		</div>
	{:else}
	<div class="setup-card card">
		<header class="head">
			<div class="brand">
				<span class="logo">
					<svg viewBox="0 0 64 64" aria-hidden="true">
						<rect x="2" y="2" width="60" height="60" rx="18" fill="currentColor" opacity="0.14" />
						<path
							d="M19 45V26c0-2.2 1.8-4 4-4h4l3 3h9c2.2 0 4 1.8 4 4v16"
							fill="none"
							stroke="currentColor"
							stroke-width="3.2"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
						<circle cx="27" cy="35" r="2.6" fill="currentColor" />
						<circle cx="37" cy="35" r="2.6" fill="currentColor" />
					</svg>
				</span>
				<div>
					<h1>喵唔喵图床 · 初始化向导</h1>
					<p class="muted">四步完成部署，向导成功后永久关闭</p>
				</div>
			</div>
		</header>

		{#if data.repair}
			<div class="alert warn reinit">
				当前处于修复模式：完成向导会覆盖现有 config.json，并重置管理员账号与密码。
			</div>
		{/if}

		<div class="stepper">
			{#each steps as item, index}
				<div class="step-item" class:active={step === index + 1} class:done={step > index + 1}>
					<span class="index">{step > index + 1 ? '✓' : index + 1}</span>
					<span class="label">
						<strong>{item.title}</strong>
						<em>{item.desc}</em>
					</span>
				</div>
			{/each}
		</div>

		<div class="body">
			{#if step === 1}
				<div class="step-head">
					<h2>连接 GitHub 仓库</h2>
					<p class="muted">图片与元数据都会写入该仓库，后端会实时校验 Token 的读写权限。</p>
				</div>

				{#if data.requiresToken}
					<div class="field">
						<span class="label">初始化令牌（SETUP_TOKEN）</span>
						<input type="password" bind:value={setupToken} placeholder="部署时配置的一次性令牌" />
						<span class="hint">用于防止部署后被他人抢先初始化，初始化完成后可从环境变量中移除。</span>
					</div>
				{/if}

				<div class="field">
					<span class="label">GitHub Token</span>
					<input
						type="password"
						bind:value={githubToken}
						on:input={handleTokenInput}
						placeholder="ghp_... 或 github_pat_..."
						autocomplete="off"
					/>
					<span class="hint">
						Token 需要具备该仓库 Contents 的读写权限；服务端使用 AES-256-CBC 加密后存入 data/secret.json，
						明文不落盘、不打印、不返回前端。
					</span>
				</div>

				<div class="repo-picker">
					<div class="row wrap">
						<button class="btn" on:click={loadRepos} disabled={loadingRepos}>
							{#if loadingRepos}<span class="spin"></span>{/if}
							读取我的仓库列表
						</button>
						<span class="muted small">Token 仅由服务端调用 GitHub，浏览器不直接接触</span>
					</div>

					{#if repoListError}
						<div class="alert error mt">{repoListError}</div>
					{/if}

					{#if repoList.length > 0}
						<input type="text" class="repo-filter" bind:value={repoFilter} placeholder="搜索仓库名…" />
						<div class="repo-list">
							{#each filteredRepos as item (item.fullName)}
								<button
									type="button"
									class="repo-item"
									class:active={selectedRepoName === item.fullName}
									on:click={() => selectRepo(item)}
								>
									<span class="repo-name">{item.fullName}</span>
									<span class="repo-tags">
										<span class="badge {item.private ? 'warn' : 'ok'}">
											{item.private ? '私有' : '公开'}
										</span>
										{#if !item.canPush}
											<span class="badge danger">无写入权限</span>
										{/if}
									</span>
								</button>
							{:else}
								<p class="muted small pad">没有匹配的仓库，可手动填写下方信息</p>
							{/each}
						</div>
						{#if repoTruncated}
							<p class="hint">仅显示最近更新的 100 个仓库，未找到请手动填写下方信息。</p>
						{/if}
					{/if}
				</div>

				<div class="grid-2">
					<div class="field">
						<span class="label">仓库所有者</span>
						<input
							type="text"
							bind:value={owner}
							on:input={invalidateVerify}
							placeholder="例如 octocat"
							autocomplete="off"
						/>
					</div>
					<div class="field">
						<span class="label">仓库名称</span>
						<input
							type="text"
							bind:value={repoName}
							on:input={invalidateVerify}
							placeholder="例如 my-images"
							autocomplete="off"
						/>
					</div>
				</div>

				<div class="field">
					<span class="label">分支</span>
					<input type="text" bind:value={branch} on:input={invalidateVerify} placeholder="main" />
					<span class="hint">
						{#if selectedRepoName}
							已选择 {selectedRepoName}，分支默认取仓库默认分支，可手动修改。
						{:else}
							也可以直接手动填写所有者、仓库名与分支。
						{/if}
					</span>
				</div>

				<div class="row">
					<button class="btn" on:click={verifyGithub} disabled={verifying}>
						{#if verifying}<span class="spin"></span>{/if}
						校验连接
					</button>
					{#if verified}<span class="badge ok">已校验</span>{/if}
				</div>

				{#if verifyError}
					<div class="alert error mt">{verifyError}</div>
				{/if}
				{#if verifyOk}
					<div class="alert ok mt">{verifyOk}</div>
				{/if}
			{:else if step === 2}
				<div class="step-head">
					<h2>安全设置</h2>
					<p class="muted">管理员密码会以 bcrypt 哈希形式写入 config.json，系统不保存明文。</p>
				</div>

				<div class="field">
					<span class="label">管理员账号</span>
					<input
						type="text"
						bind:value={username}
						placeholder="默认 admin"
						autocomplete="off"
						maxlength="32"
					/>
					<span class="hint">
						2~32 位字母、数字、_ . -；账号名会写入会话身份，后续开放他人权限时用于区分使用者。
					</span>
				</div>

				<div class="field">
					<span class="label">管理员密码</span>
					<input type="password" bind:value={password} placeholder="至少 8 位" autocomplete="new-password" />
				</div>

				<div class="field">
					<span class="label">确认密码</span>
					<input
						type="password"
						bind:value={confirmPassword}
						placeholder="再次输入密码"
						autocomplete="new-password"
					/>
				</div>

				<div class="field">
					<span class="label">会话有效期（天）</span>
					<input type="number" min="1" max="365" bind:value={sessionDays} />
					<span class="hint">登录成功后签发 HttpOnly + Secure + SameSite=Lax 的会话 Cookie，默认 7 天。</span>
				</div>
			{:else if step === 3}
				<div class="step-head">
					<h2>上传与 CDN 配置</h2>
					<p class="muted">限制单文件大小，配置图片访问时使用的 CDN 加速节点。</p>
				</div>

				<div class="grid-2">
					<div class="field">
						<span class="label">单文件上限（KB）</span>
						<input type="number" min="1" max="102400" bind:value={maxSizeKB} />
						<span class="hint">默认 3072KB（3MB），后续可在设置页修改。</span>
					</div>
					<div class="field">
						<span class="label">图片访问路由前缀</span>
						<input type="text" bind:value={imageRoute} placeholder={'留空即根路径 /{file_path}'} />
						<span class="hint">例如填写 img，外链形如 https://域名/img/2026/12/a.webp</span>
					</div>
				</div>

				<div class="field">
					<span class="label">站点地址（可选）</span>
					<input type="text" bind:value={siteUrl} placeholder="留空自动使用当前访问域名" />
					<span class="hint">用于生成稳定的外链地址，例如 https://img.example.com</span>
				</div>

				<div class="cdn-section">
					<div class="row space-between">
						<span class="label">CDN 列表（按顺序探测，返回第一个可用节点）</span>
					</div>

					<div class="cdn-list">
						{#each cdns as cdn, index}
							<div class="cdn-row">
								<input type="text" bind:value={cdn.name} class="cdn-name" placeholder="名称" />
								<input type="text" bind:value={cdn.url} class="cdn-url" placeholder="https://..." />
								<button class="btn sm danger" on:click={() => removeCdn(index)}>移除</button>
							</div>
						{/each}
					</div>

					<div class="templates">
						<span class="muted small">快速添加模板：</span>
						{#each templates as template}
							<button class="btn sm" on:click={() => addTemplate(template)}>+ {template.name}</button>
						{/each}
					</div>

					<div class="cdn-row custom">
						<input type="text" bind:value={customName} class="cdn-name" placeholder="自定义名称" />
						<input type="text" bind:value={customUrl} class="cdn-url" placeholder="https://your-cdn.com/" />
						<button class="btn sm" on:click={addCustom}>添加</button>
					</div>

					<p class="hint">
						模板占位符：{'{owner}'}、{'{repo}'}、{'{branch}'} 会被自动替换为仓库信息。
					</p>
				</div>
			{:else}
				<div class="step-head">
					<h2>确认并完成初始化</h2>
					<p class="muted">确认信息无误后点击「完成初始化」，配置只写入本机 data/config.json，不会提交到 GitHub 仓库。</p>
				</div>

				<div class="summary">
					<div class="summary-row">
						<span>管理员账号</span>
						<strong class="mono">{username || 'admin'}</strong>
					</div>
					<div class="summary-row">
						<span>仓库</span>
						<strong class="mono">{owner}/{repoName}@{branch}</strong>
					</div>
					<div class="summary-row">
						<span>上传上限</span>
						<strong>{maxSizeKB} KB</strong>
					</div>
					<div class="summary-row">
						<span>图片路由</span>
						<strong class="mono">/{imageRoute ? `${imageRoute}/` : ''}{'{file_path}'}</strong>
					</div>
					<div class="summary-row">
						<span>会话有效期</span>
						<strong>{sessionDays} 天</strong>
					</div>
					<div class="summary-row">
						<span>CDN 节点</span>
						<strong>{cdns.length} 个</strong>
					</div>
					<div class="summary-row">
						<span>站点地址</span>
						<strong class="mono">{siteUrl || '自动使用当前域名'}</strong>
					</div>
				</div>

				{#if finishError}
					<div class="alert error mt">{finishError}</div>
				{/if}
			{/if}

			{#if transitionError}
				<div class="alert error mt">{transitionError}</div>
			{/if}
		</div>

		<footer class="foot">
			<button class="btn" on:click={prev} disabled={step === 1 || finishing}>上一步</button>
			<div class="grow"></div>
			{#if step < 4}
				<button class="btn primary" on:click={next}>下一步</button>
			{:else}
				<button class="btn primary" on:click={finish} disabled={finishing}>
					{#if finishing}<span class="spin"></span>{/if}
					完成初始化
				</button>
			{/if}
		</footer>
	</div>
	{/if}
</div>

<style>
	.setup-page {
		min-height: 100vh;
		padding: 48px 20px;
		background:
			radial-gradient(circle at 12% 8%, rgba(91, 91, 214, 0.13), transparent 40%),
			radial-gradient(circle at 88% 92%, rgba(31, 157, 107, 0.1), transparent 44%),
			var(--bg);
		display: flex;
		justify-content: center;
		align-items: flex-start;
	}

	.setup-card {
		width: 100%;
		max-width: 760px;
		box-shadow: var(--shadow);
		overflow: hidden;
	}

	.head {
		padding: 22px 24px 16px;
	}

	.brand {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.logo {
		width: 38px;
		height: 38px;
		color: var(--primary);
		flex: none;
	}

	.logo svg {
		width: 100%;
		height: 100%;
	}

	.brand h1 {
		font-size: 17px;
	}

	.brand p {
		font-size: 12.5px;
	}

	.stepper {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 8px;
		padding: 0 24px 18px;
		border-bottom: 1px solid var(--line);
	}

	.step-item {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 10px;
		border-radius: 10px;
		background: var(--panel-2);
		border: 1px solid transparent;
	}

	.step-item.active {
		background: var(--primary-soft);
		border-color: #d8d7fb;
	}

	.step-item.done .index {
		background: var(--ok);
		color: #fff;
	}

	.index {
		width: 22px;
		height: 22px;
		border-radius: 99px;
		background: #fff;
		border: 1px solid var(--line-strong);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: 12px;
		font-weight: 700;
		flex: none;
	}

	.step-item.active .index {
		background: var(--primary);
		border-color: var(--primary);
		color: #fff;
	}

	.label {
		display: flex;
		flex-direction: column;
		line-height: 1.35;
		overflow: hidden;
	}

	.label strong {
		font-size: 12.5px;
	}

	.label em {
		font-style: normal;
		font-size: 11px;
		color: var(--muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.body {
		padding: 22px 24px 8px;
		min-height: 320px;
	}

	.step-head {
		margin-bottom: 18px;
	}

	.step-head h2 {
		font-size: 16px;
		margin-bottom: 4px;
	}

	.step-head p {
		font-size: 12.8px;
	}

	.grid-2 {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 14px;
	}

	.mt {
		margin-top: 14px;
	}

	.repair {
		max-width: 520px;
	}

	.repair .body {
		padding: 20px 24px 26px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.kv {
		display: grid;
		grid-template-columns: 84px 1fr;
		gap: 8px 12px;
		font-size: 12.5px;
		color: var(--muted);
	}

	.kv strong {
		color: var(--text);
		font-weight: 600;
		word-break: break-all;
	}

	.btn.block {
		width: 100%;
		justify-content: center;
	}

	.divider {
		display: flex;
		align-items: center;
		gap: 12px;
		color: var(--muted);
		font-size: 12px;
	}

	.divider::before,
	.divider::after {
		content: '';
		flex: 1;
		height: 1px;
		background: var(--line);
	}

	.hint.center {
		text-align: center;
		margin: 0;
	}

	.reinit {
		margin: 0 24px 14px;
	}

	.row.wrap {
		flex-wrap: wrap;
	}

	.repo-picker {
		margin-bottom: 16px;
		padding: 12px 14px;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
		background: var(--panel-2);
	}

	.repo-filter {
		margin-top: 10px;
		padding: 7px 10px !important;
		font-size: 12.5px;
	}

	.repo-list {
		margin-top: 8px;
		max-height: 208px;
		overflow: auto;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.repo-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 8px 10px;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: #fff;
		cursor: pointer;
		text-align: left;
		transition: border-color 0.15s ease, background 0.15s ease;
	}

	.repo-item:hover {
		border-color: var(--muted);
	}

	.repo-item.active {
		border-color: var(--primary);
		background: var(--primary-soft);
	}

	.repo-name {
		font-size: 12.5px;
		font-weight: 600;
		word-break: break-all;
	}

	.repo-tags {
		display: flex;
		gap: 4px;
		flex-wrap: wrap;
		flex: none;
	}

	.pad {
		padding: 6px 2px;
	}

	.row.space-between {
		justify-content: space-between;
		margin-bottom: 8px;
	}

	.cdn-section {
		margin-top: 4px;
		padding: 14px;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
		background: var(--panel-2);
	}

	.cdn-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.cdn-row {
		display: grid;
		grid-template-columns: 130px 1fr auto;
		gap: 8px;
		align-items: center;
	}

	.cdn-row.custom {
		margin-top: 10px;
		padding-top: 10px;
		border-top: 1px dashed var(--line-strong);
	}

	.cdn-name {
		padding: 7px 10px !important;
		font-size: 12.5px;
	}

	.cdn-url {
		padding: 7px 10px !important;
		font-size: 12.5px;
		font-family: var(--mono);
	}

	.templates {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
		margin-top: 12px;
	}

	.small {
		font-size: 12px;
	}

	.summary {
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
		overflow: hidden;
	}

	.summary-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding: 10px 14px;
		font-size: 13px;
		background: #fff;
	}

	.summary-row:nth-child(odd) {
		background: var(--panel-2);
	}

	.summary-row span {
		color: var(--muted);
	}

	.summary-row strong {
		font-weight: 600;
		word-break: break-all;
		text-align: right;
	}

	.foot {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 14px 24px;
		border-top: 1px solid var(--line);
		background: var(--panel-2);
	}

	.grow {
		flex: 1;
	}

	@media (max-width: 720px) {
		.stepper {
			grid-template-columns: repeat(2, 1fr);
		}

		.grid-2 {
			grid-template-columns: 1fr;
		}

		.cdn-row {
			grid-template-columns: 1fr;
		}
	}
</style>
