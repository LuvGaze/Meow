<script lang="ts">
	import { onMount } from 'svelte';
	import { APP_VERSION } from '$lib/version';

	interface VersionInfo {
		current: string;
		latest: string;
		hasUpdate: boolean;
		publishedAt: string;
		url: string;
		checkedAt: string;
		repo: string;
		error?: string;
	}

	let info: VersionInfo | null = null;
	let busy = false;
	let message = '';

	function formatTime(value: string): string {
		if (!value) return '—';
		const date = new Date(value);
		if (Number.isNaN(date.getTime())) return value;
		return date.toLocaleString('zh-CN', { hour12: false });
	}

	async function check(force: boolean) {
		busy = true;
		message = '';
		try {
			const response = await fetch(`/api/version${force ? '?force=1' : ''}`);
			const data = (await response.json().catch(() => ({}))) as VersionInfo;
			if (data.current) info = data;
			else message = '版本信息读取失败';
		} catch (err) {
			message = (err as Error).message;
		} finally {
			busy = false;
		}
	}

	onMount(() => {
		void check(false);
	});
</script>

<section class="card section">
	<h2>版本与更新</h2>
	<p class="sub">
		当前版本 <strong>v{info?.current ?? APP_VERSION}</strong>
		{#if info?.latest && !info.error}
			· 最新版本 <strong>{info.latest}</strong>
		{/if}
	</p>

	<div class="row">
		<span class="muted">上次检查：{formatTime(info?.checkedAt ?? '')}</span>
		<button type="button" class="btn sm" on:click={() => check(true)} disabled={busy}>
			{busy ? '检查中…' : '检查更新'}
		</button>
	</div>

	{#if info?.hasUpdate}
		<p class="hint warn">
			发现新版本 {info.latest}（发布于 {formatTime(info.publishedAt)}）：升级需要重新拉取镜像，
			执行 <code>docker rm -f meow</code> 后重新 <code>docker pull</code> + <code>docker run</code>，
			<code>data/</code> 数据卷不受影响。
			{#if info.url}<a href={info.url} target="_blank" rel="noreferrer">查看发布说明</a>{/if}
		</p>
	{:else if info?.error}
		<p class="hint">{info.error}</p>
	{:else if info}
		<p class="hint ok">已是最新版本。</p>
	{/if}

	{#if message}
		<p class="hint warn">{message}</p>
	{/if}
</section>

<style>
	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-top: 8px;
	}
	.hint {
		margin: 12px 0 0;
		font-size: 13px;
		line-height: 1.7;
		color: var(--text-2, #6b7280);
	}
	.hint.ok {
		color: #15803d;
	}
	.hint.warn {
		color: #b45309;
	}
	code {
		padding: 1px 5px;
		border-radius: 4px;
		background: var(--surface-2, rgba(0, 0, 0, 0.06));
		font-size: 12px;
	}
</style>
