<script lang="ts">
	import '../app.css';
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import { derived } from 'svelte/store';
	import { onMount } from 'svelte';
	import { formatBytes } from '$lib/client/utils';
	import NoticeModal from '$lib/components/NoticeModal.svelte';
	import { hasActiveUploads, uploadMeta, uploadTasks } from '$lib/client/upload-store';

	const pathname = derived(page, ($page) => $page.url.pathname);
	const barePage = derived(pathname, ($path) => $path === '/login' || $path === '/setup');
	const session = derived(page, ($page) => Boolean($page.data.session));
	/** 站点公告：由 +layout.server.ts 注入，未登录时为 null */
	const notice = derived(page, ($page) => $page.data.notice ?? null);
	/** 手动查看公告（已读用户也能重新打开） */
	let noticeOpen = false;

	$: activeTasks = $uploadTasks.filter(
		(item) => item.status === 'uploading' || item.status === 'pending'
	);
	$: totalBytes = activeTasks.reduce((sum, item) => sum + item.size, 0);
	$: sentBytes = activeTasks.reduce(
		(sum, item) => sum + (item.status === 'uploading' ? item.uploaded : 0),
		0
	);
	$: overallPercent = totalBytes > 0 ? Math.round((sentBytes / totalBytes) * 100) : 0;
	$: uploadSpeed = $uploadTasks.reduce(
		(sum, item) => sum + (item.status === 'uploading' ? item.speed : 0),
		0
	);

	const navItems = [
		{ href: '/upload', label: '上传' },
		{ href: '/gallery', label: '画廊' },
		{ href: '/settings', label: '设置' }
	];

	let busy = false;

	// 上传进行中时，无论停留在哪个页面，关闭/刷新前都给出提示
	onMount(() => {
		const handler = (event: BeforeUnloadEvent) => {
			if (hasActiveUploads()) {
				event.preventDefault();
				event.returnValue = '';
			}
		};
		window.addEventListener('beforeunload', handler);
		return () => window.removeEventListener('beforeunload', handler);
	});

	async function logout() {
		busy = true;
		try {
			await fetch('/api/auth/logout', { method: 'POST' });
		} finally {
			busy = false;
			goto('/login');
		}
	}
</script>

{#if $barePage}
	<slot />
{:else}
	<header class="topbar">
		<div class="container bar-inner">
			<a class="brand" href="/gallery">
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
				<span class="brand-text">喵唔喵图床</span>
			</a>

			<nav class="nav">
				{#each navItems as item}
					<a
						href={item.href}
						class="nav-link"
						class:active={$pathname === item.href || $pathname.startsWith(`${item.href}/`)}
					>
						{item.label}
					</a>
				{/each}
			</nav>

			<div class="right">
				{#if $notice}
					<button class="btn sm ghost" on:click={() => (noticeOpen = true)}>公告</button>
				{/if}
				{#if $session}
					<button class="btn sm ghost" on:click={logout} disabled={busy}>退出登录</button>
				{/if}
			</div>
		</div>
	</header>

	<main>
		<slot />
	</main>

	{#if $notice}
		<NoticeModal notice={$notice} forceOpen={noticeOpen} on:closed={() => (noticeOpen = false)} />
	{/if}

	{#if $pathname !== '/upload' && ($uploadMeta.running || activeTasks.length > 0)}
		<a class="upload-float" href="/upload" title="查看上传队列">
			<div class="uf-head">
				{#if $uploadMeta.running}<span class="spin"></span>{/if}
				<span>上传中 {activeTasks.length} 项</span>
				<strong>{overallPercent}%</strong>
			</div>
			<div class="uf-bar"><span style={`width:${overallPercent}%`}></span></div>
			<div class="uf-sub">
				{formatBytes(sentBytes)} / {formatBytes(totalBytes)}
				{#if uploadSpeed > 0}· {formatBytes(uploadSpeed)}/s{/if}
			</div>
		</a>
	{/if}
{/if}

<style>
	.topbar {
		position: sticky;
		top: 0;
		z-index: 40;
		background: rgba(245, 246, 250, 0.82);
		backdrop-filter: blur(14px);
		border-bottom: 1px solid var(--line);
	}

	.bar-inner {
		display: flex;
		align-items: center;
		gap: 18px;
		height: 60px;
	}

	.brand {
		display: flex;
		align-items: center;
		gap: 9px;
		font-weight: 700;
		letter-spacing: -0.01em;
	}

	.logo {
		width: 28px;
		height: 28px;
		color: var(--primary);
		display: inline-flex;
	}

	.logo svg {
		width: 100%;
		height: 100%;
	}

	.brand-text {
		font-size: 15px;
	}

	.nav {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 4px;
		background: #fff;
		border: 1px solid var(--line);
		border-radius: 99px;
		box-shadow: var(--shadow-sm);
	}

	.nav-link {
		padding: 5px 15px;
		border-radius: 99px;
		font-size: 13.5px;
		font-weight: 550;
		color: var(--text-2);
		transition: background 0.15s ease, color 0.15s ease;
	}

	.nav-link:hover {
		color: var(--text);
		background: var(--bg-soft);
	}

	.nav-link.active {
		background: var(--primary);
		color: #fff;
	}

	.right {
		margin-left: auto;
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.upload-float {
		position: fixed;
		right: 20px;
		bottom: 20px;
		z-index: 120;
		width: 232px;
		padding: 11px 13px;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: rgba(255, 255, 255, 0.96);
		backdrop-filter: blur(10px);
		box-shadow: var(--shadow);
		transition: transform 0.15s ease, box-shadow 0.15s ease;
	}

	.upload-float:hover {
		transform: translateY(-2px);
		box-shadow: var(--shadow-lg);
	}

	.uf-head {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 12.5px;
		color: var(--text-2);
	}

	.uf-head strong {
		margin-left: auto;
		color: var(--primary);
	}

	.uf-bar {
		height: 6px;
		margin: 7px 0 5px;
		border-radius: 99px;
		background: var(--bg-soft);
		overflow: hidden;
	}

	.uf-bar span {
		display: block;
		height: 100%;
		border-radius: 99px;
		background: linear-gradient(90deg, #7a7af0, var(--primary));
		transition: width 0.18s linear;
	}

	.uf-sub {
		font-size: 11.5px;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}

	@media (max-width: 640px) {
		.brand-text {
			display: none;
		}
	}
</style>
