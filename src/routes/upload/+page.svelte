<script lang="ts">
	import { onMount } from 'svelte';
	import Toast from '$lib/components/Toast.svelte';
	import { createToasts } from '$lib/client/toast';
	import { copyText, formatBytes } from '$lib/client/utils';
	import {
		addFiles,
		clearFinished,
		hasActiveUploads,
		removeTask,
		resetConflict,
		retryTask,
		setMetaSha,
		startUpload,
		uploadMeta,
		uploadPath,
		uploadTasks
	} from '$lib/client/upload-store';
	import type { PageData } from './$types';

	export let data: PageData;

	const toasts = createToasts();
	const maxBytes = data.maxSizeKB * 1024;

	let dragging = false;
	let fileInput: HTMLInputElement | null = null;
	let conflictDismissed = false;

	$: tasks = $uploadTasks;
	$: running = $uploadMeta.running;
	$: conflict = $uploadMeta.conflict && !conflictDismissed;
	$: pendingTasks = tasks.filter((item) => item.status === 'pending' || item.status === 'error');
	$: activeTasks = tasks.filter((item) => item.status === 'uploading' || item.status === 'pending');
	$: totalBytes = activeTasks.reduce((sum, item) => sum + item.size, 0);
	$: sentBytes = activeTasks.reduce(
		(sum, item) => sum + (item.status === 'uploading' ? item.uploaded : 0),
		0
	);
	$: overallPercent = totalBytes > 0 ? Math.round((sentBytes / totalBytes) * 100) : 0;
	$: speed = tasks.reduce((value, item) => value + (item.status === 'uploading' ? item.speed : 0), 0);
	$: remainingBytes = Math.max(totalBytes - sentBytes, 0);
	$: etaSeconds = speed > 0 ? Math.round(remainingBytes / speed) : 0;
	$: finishedCount = tasks.filter(
		(item) => item.status === 'done' || item.status === 'duplicate' || item.status === 'error'
	).length;

	function formatDuration(seconds: number): string {
		if (!Number.isFinite(seconds) || seconds <= 0) return '--';
		const minutes = Math.floor(seconds / 60);
		const rest = seconds % 60;
		return `${minutes}:${`${rest}`.padStart(2, '0')}`;
	}

	function handoff(files: FileList | File[] | null) {
		if (!files) return;
		const rejected = addFiles(files, maxBytes);
		for (const message of rejected) toasts.error(message);
	}

	async function begin() {
		if (running) return;
		conflictDismissed = false;
		const result = await startUpload();
		if (result === 'none') {
			toasts.info('没有待上传的文件');
			return;
		}
		if (result === 'conflict') {
			toasts.error('元数据已被其他操作修改，请刷新页面后重试');
			return;
		}
		toasts.ok('队列已处理完成');
	}

	async function copy(value: string, label = '外链') {
		const ok = await copyText(value);
		toasts[ok ? 'ok' : 'error'](ok ? `已复制${label}` : '复制失败，请手动选择复制');
	}

	function onDrop(event: DragEvent) {
		event.preventDefault();
		dragging = false;
		handoff(event.dataTransfer?.files ?? null);
	}

	onMount(() => {
		// 上传进行中时不要把服务端可能过期的 SHA 写回，避免误触发 409
		if (!hasActiveUploads()) setMetaSha(data.metaSha);

		const onPaste = (event: ClipboardEvent) => {
			const files = event.clipboardData?.files;
			if (files && files.length > 0) {
				event.preventDefault();
				handoff(files);
				toasts.info(`已从剪贴板读取 ${files.length} 个文件`);
			}
		};

		document.addEventListener('paste', onPaste);
		return () => document.removeEventListener('paste', onPaste);
	});
</script>

<svelte:head>
	<title>上传 · 喵唔喵图床</title>
</svelte:head>

<div class="container page">
	<div class="page-head">
		<div>
			<h1>上传图片</h1>
			<p class="sub">
				支持拖拽与剪贴板粘贴（Ctrl+V），当前上限 {data.maxSizeKB}KB；切换页面不会中断上传。
			</p>
		</div>
		<div class="row">
			{#if finishedCount > 0}
				<button class="btn" on:click={() => clearFinished()} disabled={running}>清空已完成</button>
			{/if}
			<button class="btn primary" on:click={begin} disabled={running || pendingTasks.length === 0}>
				{#if running}<span class="spin"></span>{/if}
				{running ? `上传中 ${activeTasks.length} 项` : `开始上传${pendingTasks.length ? `（${pendingTasks.length}）` : ''}`}
			</button>
		</div>
	</div>

	{#if data.metaError}
		<div class="alert error mb">{data.metaError}</div>
	{/if}

	{#if conflict}
		<div class="alert warn mb">
			<div class="row wrap">
				<span>元数据已被其他操作修改，为避免覆盖已停止上传。</span>
				<button class="btn sm" on:click={() => location.reload()}>刷新页面</button>
				<button class="btn sm ghost" on:click={() => { conflictDismissed = true; resetConflict(); }}>
					知道了
				</button>
			</div>
		</div>
	{/if}

	<div
		class="dropzone card"
		class:dragging
		on:dragover|preventDefault={() => (dragging = true)}
		on:dragleave={() => (dragging = false)}
		on:drop={onDrop}
		role="presentation"
	>
		<input
			bind:this={fileInput}
			type="file"
			accept="image/*"
			multiple
			class="hidden-input"
			on:change={(event) => {
				handoff(event.currentTarget.files);
				if (fileInput) fileInput.value = '';
			}}
		/>
		<div class="dz-inner">
			<svg viewBox="0 0 24 24" class="dz-icon" aria-hidden="true">
				<path
					d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M4 15v3a2 2 0 002 2h12a2 2 0 002-2v-3"
					fill="none"
					stroke="currentColor"
					stroke-width="1.7"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
			</svg>
			<p class="dz-title">把图片拖进来，或 <button class="link" on:click={() => fileInput?.click()}>选择文件</button></p>
			<p class="dz-hint">也可以直接 Ctrl+V 粘贴截图</p>
		</div>
	</div>

	<div class="options card">
		<div class="field">
			<span class="label">自定义存储路径（可选）</span>
			<input type="text" bind:value={$uploadPath} placeholder="例如 assets/2026，留空则按 年/月 目录自动生成" />
			<span class="hint">禁止使用 “..”，非法字符会被自动过滤；同名文件会自动追加 -1、-2 后缀。</span>
		</div>
		<div class="alert info">{data.hintText}</div>
	</div>

	{#if running || activeTasks.length > 0}
		<div class="progress-card card">
			<div class="progress-head">
				<strong>整体进度 {overallPercent}%</strong>
				<span class="mono muted">
					{formatBytes(sentBytes)} / {formatBytes(totalBytes)}
					{#if speed > 0}· {formatBytes(speed)}/s · 剩余 {formatDuration(etaSeconds)}{/if}
				</span>
			</div>
			<div class="bar"><span style={`width:${overallPercent}%`}></span></div>
		</div>
	{/if}

	<div class="list">
		{#each tasks as item (item.id)}
			<div class="item card">
				<div class="thumb">
					<img src={item.preview} alt={item.name} />
				</div>
				<div class="meta">
					<div class="name">{item.name}</div>
					<div class="sub">
						{formatBytes(item.size)}
						{#if item.md5}<span class="mono md5">MD5 {item.md5.slice(0, 12)}…</span>{/if}
					</div>

					{#if item.status === 'uploading'}
						<div class="bar sm"><span style={`width:${item.progress}%`}></span></div>
						<div class="sub">
							<span>{item.message}</span>
							{#if item.speed > 0}
								<span class="mono">{formatBytes(item.speed)}/s</span>
							{/if}
						</div>
					{:else if item.url}
						<div class="url mono">{item.url}</div>
						<div class="status">
							<span class="badge {item.status === 'error' ? 'danger' : 'ok'}">{item.message}</span>
						</div>
					{:else}
						<div class="status">
							<span class="badge {item.status === 'error' ? 'danger' : item.status === 'hashing' ? 'warn' : 'warn'}">
								{item.message}
							</span>
						</div>
					{/if}
				</div>
				<div class="actions">
					{#if item.url}
						<button class="btn sm" on:click={() => copy(item.url)}>复制外链</button>
						<button class="btn sm" on:click={() => copy(`![${item.name}](${item.url})`, ' Markdown')}>
							复制 MD
						</button>
					{/if}
					{#if item.status === 'error'}
						<button class="btn sm" on:click={() => retryTask(item.id)}>重试</button>
					{/if}
					{#if item.status !== 'uploading'}
						<button class="btn sm ghost" on:click={() => removeTask(item.id)}>移除</button>
					{/if}
				</div>
			</div>
		{:else}
			<div class="empty card">还没有选择图片，拖拽或粘贴即可加入队列</div>
		{/each}
	</div>
</div>

<Toast items={$toasts} onDismiss={toasts.dismiss} />

<style>
	.mb {
		margin-bottom: 14px;
	}

	.row.wrap {
		flex-wrap: wrap;
		justify-content: space-between;
	}

	.dropzone {
		padding: 34px 20px;
		text-align: center;
		border: 1.5px dashed var(--line-strong);
		background: linear-gradient(180deg, #fff, var(--panel-2));
		cursor: pointer;
		transition: border-color 0.15s ease, background 0.15s ease;
	}

	.dropzone.dragging {
		border-color: var(--primary);
		background: var(--primary-soft);
	}

	.hidden-input {
		display: none;
	}

	.dz-icon {
		width: 34px;
		height: 34px;
		color: var(--primary);
	}

	.dz-title {
		font-weight: 600;
		margin-top: 8px;
	}

	.dz-hint {
		color: var(--muted);
		font-size: 12.5px;
		margin-top: 2px;
	}

	.link {
		border: none;
		background: none;
		padding: 0;
		color: var(--primary);
		font-weight: 600;
		cursor: pointer;
	}

	.options {
		margin-top: 14px;
		padding: 16px 18px 4px;
	}

	.options .alert {
		margin-bottom: 14px;
	}

	.progress-card {
		margin-top: 14px;
		padding: 12px 14px;
	}

	.progress-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		font-size: 12.5px;
		margin-bottom: 8px;
		flex-wrap: wrap;
	}

	.bar {
		height: 7px;
		border-radius: 99px;
		background: var(--bg-soft);
		overflow: hidden;
	}

	.bar span {
		display: block;
		height: 100%;
		border-radius: 99px;
		background: linear-gradient(90deg, #7a7af0, var(--primary));
		transition: width 0.18s linear;
	}

	.bar.sm {
		height: 5px;
		margin: 6px 0 4px;
	}

	.list {
		margin-top: 14px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.item {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 12px 14px;
	}

	.thumb {
		width: 60px;
		height: 60px;
		border-radius: 10px;
		overflow: hidden;
		background: var(--bg-soft);
		flex: none;
	}

	.thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.meta {
		min-width: 0;
		flex: 1;
	}

	.name {
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.sub {
		color: var(--muted);
		font-size: 12.5px;
		display: flex;
		gap: 10px;
		flex-wrap: wrap;
	}

	.md5 {
		color: #9aa0b4;
	}

	.url {
		margin-top: 4px;
		color: var(--primary-deep);
		word-break: break-all;
	}

	.status {
		margin-top: 6px;
	}

	.actions {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
		justify-content: flex-end;
	}

	@media (max-width: 720px) {
		.item {
			flex-wrap: wrap;
		}

		.actions {
			width: 100%;
			justify-content: flex-start;
		}
	}
</style>
