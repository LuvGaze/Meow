<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import Toast from '$lib/components/Toast.svelte';
	import ImageDetail from '$lib/components/ImageDetail.svelte';
	import { createToasts } from '$lib/client/toast';
	import { buildLinks, formatBytes, parseTags, thumbUrl } from '$lib/client/utils';
	import type { PublicImage } from '$lib/types';
	import type { PageData } from './$types';
	export let data: PageData;
	const toasts = createToasts();
	let images: PublicImage[] = [...data.images];
	let metaSha: string | null = data.metaSha;
	let metaError = data.metaError;
	let query = '';
	let activeTag = '';
	let selected: PublicImage | null = null;
	let detailOpen = false;
	let restoring = false;
	let visibleCount = 24;
	type Layout = 'masonry' | 'grid' | 'list';
	let layout: Layout = 'masonry';
	/** 默认显示缩略图，可切换为原图，选择会记住 */ let useThumb = true;
	/** 记录缩略图加载失败的图片，失败时回退到原图 */ let thumbFailed: Record<string, boolean> = {};
	/** 多选状态 */ let selecting = false;
	let selectedIds: string[] = [];
	let tagInput = '';
	let batchBusy = false;
	onMount(() => {
		try {
			const saved = localStorage.getItem('meow:gallery-layout');
			if (saved === 'grid' || saved === 'list' || saved === 'masonry') layout = saved;
			if (localStorage.getItem('meow:gallery-thumb') === '0') useThumb = false;
		} catch {
			/* 隐私模式下 localStorage 不可用时忽略 */
		}
	});
	function setLayout(next: Layout) {
		layout = next;
		visibleCount = 24;
		try {
			localStorage.setItem('meow:gallery-layout', next);
		} catch {
			/* ignore */
		}
	}
	function setThumb(next: boolean) {
		useThumb = next;
		try {
			localStorage.setItem('meow:gallery-thumb', next ? '1' : '0');
		} catch {
			/* ignore */
		}
	}
	$: filtered = images.filter((image) => {
		const keyword = query.trim().toLowerCase();
		const matchKeyword =
			!keyword ||
			image.title.toLowerCase().includes(keyword) ||
			image.description.toLowerCase().includes(keyword) ||
			image.filename.toLowerCase().includes(keyword) ||
			image.tags.some((tag) => tag.toLowerCase().includes(keyword));
		const matchTag = !activeTag || image.tags.includes(activeTag);
		return matchKeyword && matchTag;
	});
	$: visibleImages = filtered.slice(0, visibleCount);
	$: hasMore = visibleImages.length < filtered.length;
	$: if (query || activeTag) {
		visibleCount = 24;
	}
	/** 触底自动追加，避免一次性渲染大量图片造成卡顿 */ function infiniteScroll(node: HTMLElement) {
		if (!('IntersectionObserver' in window)) return {};
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting) && hasMore) {
					visibleCount += 40;
				}
			},
			{ rootMargin: '600px 0px' },
		);
		observer.observe(node);
		return { destroy: () => observer.disconnect() };
	}
	$: allTags = (() => {
		const counter = new Map<string, number>();
		for (const image of images) {
			for (const tag of image.tags) {
				counter.set(tag, (counter.get(tag) ?? 0) + 1);
			}
		}
		return [...counter.entries()]
			.sort((a, b) => b[1] - a[1])
			.map(([tag, count]) => ({ tag, count }));
	})();
	function openDetail(image: PublicImage) {
		selected = image;
		detailOpen = true;
	}
	function onSaved(event: CustomEvent<{ image: PublicImage; metaSha: string }>) {
		const updated = event.detail.image;
		images = images.map((item) => (item.id === updated.id ? updated : item));
		metaSha = event.detail.metaSha;
		selected = updated;
	}
	function onDeleted(event: CustomEvent<{ metaSha: string }>) {
		const removedId = selected?.id;
		if (removedId) images = images.filter((item) => item.id !== removedId);
		metaSha = event.detail.metaSha;
		detailOpen = false;
	}
	function onRetried(event: CustomEvent<{ metaSha: string; id: string }>) {
		images = images.filter((item) => item.id !== event.detail.id);
		metaSha = event.detail.metaSha;
		detailOpen = false;
	}
	function onToast(event: CustomEvent<{ type: 'ok' | 'error' | 'info'; text: string }>) {
		toasts[event.detail.type](event.detail.text);
	}
	async function restoreBackup() {
		if (restoring) return;
		restoring = true;
		try {
			const response = await fetch('/api/meta/restore', { method: 'POST' });
			const result = await response.json().catch(() => ({}));
			if (!response.ok) {
				toasts.error(result.error ?? '回滚失败');
				return;
			}
			toasts.ok(`已回滚到备份 ${result.file}`);
			await goto('/gallery', { invalidateAll: true });
		} catch (err) {
			toasts.error((err as Error).message);
		} finally {
			restoring = false;
		}
	}
	/** 缩略图优先直连已探测可用的 CDN，避免每张图都经过本站 302 */ function encodePath(
		path: string,
	): string {
		return path
			.split('/')
			.map((segment) => encodeURIComponent(segment))
			.join('/');
	}
	$: stats = data.stats;
	$: repoUsedMB = data.repoSizeKB === null ? null : data.repoSizeKB / 1024;
	$: usedPercent = repoUsedMB === null ? 0 : Math.min(100, (repoUsedMB / data.repoQuotaMB) * 100);
	$: topTags = stats.tags.slice(0, 8);
	$: topMonths = stats.months.slice(0, 6);
	function linkOf(image: PublicImage): string {
		if (data.assetBase) return `${data.assetBase}${encodePath(image.path)}`;
		return buildLinks(data.siteUrl, data.imageRoute, image.path, image.title || image.filename).url;
	}
	/** 画廊默认使用缩略图，失败或手动切换为原图时回退原文件 */ function srcOf(
		image: PublicImage,
	): string {
		const original = linkOf(image);
		if (!useThumb || thumbFailed[image.id]) return original;
		const width = layout === 'list' ? 160 : layout === 'grid' ? 360 : 480;
		return thumbUrl(original, width);
	}
	function onThumbError(image: PublicImage) {
		thumbFailed = { ...thumbFailed, [image.id]: true };
	}
	function isSelected(id: string): boolean {
		return selectedIds.includes(id);
	}
	function toggleSelect(id: string) {
		selectedIds = isSelected(id) ? selectedIds.filter((item) => item !== id) : [...selectedIds, id];
	}
	function onTileClick(image: PublicImage) {
		if (selecting) toggleSelect(image.id);
		else openDetail(image);
	}
	function startSelect() {
		selecting = true;
	}
	function exitSelect() {
		selecting = false;
		selectedIds = [];
		tagInput = '';
	}
	function selectAllFiltered() {
		if (filtered.length > 200) {
			selectedIds = filtered.slice(0, 200).map((item) => item.id);
			toasts.info('一次最多批量操作 200 张，已选择前 200 张');
			return;
		}
		selectedIds = filtered.map((item) => item.id);
	}
	async function batchTags(mode: 'add' | 'remove') {
		const tags = parseTags(tagInput);
		if (tags.length === 0) {
			toasts.info('请先填写标签，多个标签用逗号分隔');
			return;
		}
		batchBusy = true;
		try {
			const response = await fetch('/api/images/batch', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: mode === 'add' ? 'tag-add' : 'tag-remove',
					ids: selectedIds,
					tags,
					metaSha,
				}),
			});
			const result = await response.json().catch(() => ({}));
			if (!response.ok) {
				toasts.error(result.error ?? '批量更新失败');
				return;
			}
			const updated = result.images as PublicImage[];
			images = images.map((item) => updated.find((next) => next.id === item.id) ?? item);
			metaSha = result.metaSha;
			toasts.ok(`${mode === 'add' ? '已添加' : '已移除'}标签，共更新 ${result.updated} 张`);
			exitSelect();
		} catch (err) {
			toasts.error((err as Error).message);
		} finally {
			batchBusy = false;
		}
	}
	async function batchDelete() {
		if (selectedIds.length === 0) return;
		if (!window.confirm(`确认删除选中的 ${selectedIds.length} 张图片？该操作不可恢复。`)) return;
		batchBusy = true;
		try {
			const response = await fetch('/api/images/batch', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action: 'delete', ids: selectedIds, metaSha }),
			});
			const result = await response.json().catch(() => ({}));
			if (!response.ok) {
				toasts.error(result.error ?? '批量删除失败');
				return;
			}
			const deleted = new Set<string>(result.deleted ?? []);
			images = images.filter((item) => !deleted.has(item.id));
			if (typeof result.metaSha === 'string' || result.metaSha === null) metaSha = result.metaSha;
			if (result.failed?.length) {
				toasts.error(`已删除 ${deleted.size} 张，${result.failed.length} 张失败，可稍后重试`);
			} else {
				toasts.ok(`已删除 ${deleted.size} 张图片`);
			}
			exitSelect();
		} catch (err) {
			toasts.error((err as Error).message);
		} finally {
			batchBusy = false;
		}
	}
</script>

<svelte:head><title>画廊 · 喵唔喵图床</title></svelte:head>
<div class="container page">
	<div class="page-head">
		<div>
			<h1>画廊</h1>
			<p class="sub">共 {images.length} 张图片，点击卡片查看详情、编辑与复制外链</p>
		</div>
		<a class="btn primary" href="/upload">上传图片</a>
	</div>
	<section class="stats card">
		<div class="stat-grid">
			<div class="stat">
				<span class="k">图片数量</span> <strong>{stats.count}</strong>
				<span class="s">正常 {stats.okCount} · 异常 {stats.inconsistentCount}</span>
			</div>
			<div class="stat">
				<span class="k">仓库体积</span>
				<strong>{repoUsedMB === null ? '—' : formatBytes(repoUsedMB * 1024 * 1024)}</strong>
				<span class="s">上限 {data.repoQuotaMB / 1024} GB</span>
			</div>
			<div class="stat">
				<span class="k">最大图片</span>
				<strong>{stats.largest ? formatBytes(stats.largest.size) : '—'}</strong>
				<span class="s ellipsis">{stats.largest?.path ?? '暂无'}</span>
			</div>
		</div>
		<div class="usage">
			<div class="bar"><i style={`width:${usedPercent}%`}></i></div>
			<span> 仓库已用 {usedPercent.toFixed(1)}%（体积含历史版本，2 GB 为 GitHub 建议上限） </span>
		</div>
		{#if topTags.length || topMonths.length}
			<details class="more">
				<summary>标签分布与按月统计</summary>
				<div class="more-grid">
					<div>
						<h4>标签</h4>
						{#each topTags as item}
							<p><span>{item.tag}</span><em>{item.count} 张 · {formatBytes(item.bytes)}</em></p>
						{/each}
					</div>
					<div>
						<h4>按月</h4>
						{#each topMonths as item}
							<p><span>{item.month}</span><em>{item.count} 张 · {formatBytes(item.bytes)}</em></p>
						{/each}
					</div>
				</div>
			</details>
		{/if}
	</section>
	{#if data.privateRepo}
		<div class="alert error mb">
			<span>
				当前图片仓库是私有仓库：jsDelivr、Statically、raw.githubusercontent、ghproxy 等 CDN
				均无法读取私有内容， 缩略图和图片外链会加载失败（表现为破图或 404）。请到 GitHub 仓库
				Settings → 把可见性改为 Public， 或在设置页更换为公开仓库。
			</span>
		</div>
	{/if}
	{#if metaError}
		<div class="alert error mb">
			<div class="row wrap">
				<span>{metaError}</span>
				<button class="btn sm" on:click={() => goto('/gallery', { invalidateAll: true })}
					>重试</button
				>
				<button class="btn sm" on:click={restoreBackup} disabled={restoring}>
					{#if restoring}<span class="spin"></span>{/if} 回滚最近备份
				</button>
			</div>
		</div>
	{/if}
	<div class="toolbar card">
		<input
			type="text"
			class="search"
			bind:value={query}
			placeholder="按标题、描述、文件名或标签检索…"
		/>
		<div class="tags">
			<button class="tag-btn" class:active={!activeTag} on:click={() => (activeTag = '')}
				>全部</button
			>
			{#each allTags as item}
				<button
					class="tag-btn"
					class:active={activeTag === item.tag}
					on:click={() => (activeTag = activeTag === item.tag ? '' : item.tag)}
				>
					{item.tag}<em>{item.count}</em>
				</button>
			{/each}
		</div>
		<div class="view-switch">
			<span class="label">排版</span>
			<button class:active={layout === 'masonry'} on:click={() => setLayout('masonry')}
				>瀑布流</button
			> <button class:active={layout === 'grid'} on:click={() => setLayout('grid')}>网格</button>
			<button class:active={layout === 'list'} on:click={() => setLayout('list')}>列表</button>
			<span class="divider"></span> <span class="label">显示</span>
			<button class:active={useThumb} on:click={() => setThumb(true)}>缩略图</button>
			<button class:active={!useThumb} on:click={() => setThumb(false)}>原图</button>
			<span class="divider"></span>
			<button class:active={selecting} on:click={selecting ? exitSelect : startSelect}>多选</button>
		</div>
	</div>
	{#if selecting}
		<div class="batch card">
			<div class="batch-row">
				<strong>已选 {selectedIds.length} 张</strong>
				<button class="btn sm" on:click={selectAllFiltered} disabled={batchBusy}
					>全选筛选结果</button
				> <button class="btn sm" on:click={exitSelect} disabled={batchBusy}>取消</button>
				<button
					class="btn sm danger"
					on:click={batchDelete}
					disabled={batchBusy || selectedIds.length === 0}
				>
					删除选中
				</button>
			</div>
			<div class="batch-row">
				<input
					class="search"
					type="text"
					bind:value={tagInput}
					placeholder="批量标签，多个用逗号分隔，例如：博客, 头图"
				/>
				<button
					class="btn sm"
					on:click={() => batchTags('add')}
					disabled={batchBusy || selectedIds.length === 0}
				>
					添加标签
				</button>
				<button
					class="btn sm"
					on:click={() => batchTags('remove')}
					disabled={batchBusy || selectedIds.length === 0}
				>
					移除标签
				</button>
				{#if batchBusy}<span class="spin"></span>{/if}
			</div>
		</div>
	{/if}
	{#if filtered.length === 0}
		<div class="empty card">
			{#if images.length === 0}
				还没有图片，去 <a class="link" href="/upload">上传第一张</a> 吧
			{:else}
				没有符合筛选条件的图片
			{/if}
		</div>
	{:else}
		<div class="tiles {layout}">
			{#each visibleImages as image (image.id)}
				<button
					class="tile"
					class:selected={isSelected(image.id)}
					class:selectable={selecting}
					on:click={() => onTileClick(image)}
					title={image.title || image.filename}
				>
					<img
						src={srcOf(image)}
						alt={image.title || image.filename}
						loading="lazy"
						decoding="async"
						on:error={() => onThumbError(image)}
					/>
					{#if selecting}
						<span class="pick" class:on={isSelected(image.id)}
							>{isSelected(image.id) ? '✓' : ''}</span
						>
					{/if}
					{#if image.status !== 'ok'}
						<span class="tile-flag {image.status}">
							{image.status === 'inconsistent' ? '数据不一致' : '删除中'}
						</span>
					{/if}
					<span class="overlay">
						<span class="tile-title">{image.title || image.filename}</span>
						<span class="tile-meta">
							{formatBytes(image.size)}
							{#if image.status === 'inconsistent'}<span class="badge danger">异常</span>{/if}
							{#if image.status === 'deleting'}<span class="badge warn">删除中</span>{/if}
						</span>
					</span>
				</button>
			{/each}
		</div>
		{#if hasMore}
			<div class="sentinel" use:infiniteScroll>
				<span class="spin"></span> 加载更多（{visibleImages.length}/{filtered.length}）
			</div>
		{/if}
	{/if}
</div>
<ImageDetail
	open={detailOpen}
	image={selected}
	origin={data.siteUrl}
	imageRoute={data.imageRoute}
	{metaSha}
	on:close={() => (detailOpen = false)}
	on:saved={onSaved}
	on:deleted={onDeleted}
	on:retried={onRetried}
	on:toast={onToast}
/><Toast items={$toasts} onDismiss={toasts.dismiss} />

<style>
	.mb {
		margin-bottom: 14px;
	}
	.row.wrap {
		flex-wrap: wrap;
		justify-content: space-between;
	}
	.toolbar {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px 14px;
		margin-bottom: 16px;
	}
	.search {
		border-color: transparent !important;
		background: var(--panel-2) !important;
	}
	.tags {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}
	.tag-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 3px 10px;
		border-radius: 99px;
		border: 1px solid var(--line);
		background: #fff;
		color: var(--text-2);
		font-size: 12.5px;
		cursor: pointer;
		transition: all 0.15s ease;
	}
	.tag-btn:hover {
		border-color: var(--muted);
	}
	.tag-btn.active {
		background: var(--primary);
		border-color: var(--primary);
		color: #fff;
	}
	.tag-btn em {
		font-style: normal;
		font-size: 11px;
		opacity: 0.7;
	}
	.tiles.masonry {
		column-count: 4;
		column-gap: 12px;
	}
	.tiles.masonry .tile {
		margin: 0 0 12px;
		break-inside: avoid;
	}
	.tiles.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
		gap: 12px;
	}
	.tiles.grid .tile {
		margin: 0;
	}
	.tiles.grid .tile img {
		width: 100%;
		height: auto;
		aspect-ratio: 1 / 1;
		object-fit: cover;
	}
	.tiles.list {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.tiles.list .tile {
		display: flex;
		align-items: center;
		margin: 0;
	}
	.tiles.list .tile img {
		width: 112px;
		height: 78px;
		flex: 0 0 auto;
		object-fit: cover;
	}
	.tiles.list .overlay {
		position: static;
		flex: 1;
		min-width: 0;
		padding: 8px 12px;
		background: none;
		color: var(--text);
		opacity: 1;
	}
	.tiles.list .tile-title {
		font-size: 14px;
	}
	.tiles.list .tile-meta {
		color: var(--text-2);
	}
	.tile {
		position: relative;
		display: block;
		width: 100%;
		margin: 0 0 12px;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: 12px;
		overflow: hidden;
		background: var(--panel);
		cursor: zoom-in;
		break-inside: avoid;
		box-shadow: var(--shadow-sm);
		transition:
			transform 0.16s ease,
			box-shadow 0.16s ease;
		content-visibility: auto;
		contain-intrinsic-size: 240px;
	}
	.tile:hover {
		transform: translateY(-2px);
		box-shadow: var(--shadow);
	}
	.tile img {
		display: block;
		width: 100%;
		height: auto;
	}
	.tile-flag {
		position: absolute;
		top: 8px;
		left: 8px;
		padding: 2px 8px;
		border-radius: 99px;
		font-size: 11.5px;
		font-weight: 700;
		color: #fff;
		background: var(--danger);
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
	}
	.tile-flag.deleting {
		background: var(--warn);
	}
	.overlay {
		position: absolute;
		inset: auto 0 0 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 22px 10px 9px;
		background: linear-gradient(to top, rgba(12, 14, 22, 0.72), rgba(12, 14, 22, 0));
		color: #fff;
		opacity: 0;
		transition: opacity 0.16s ease;
		text-align: left;
	}
	.tile:hover .overlay {
		opacity: 1;
	}
	.tile-title {
		font-size: 12.5px;
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.tile-meta {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 11.5px;
		opacity: 0.85;
	}
	.link {
		color: var(--primary);
		font-weight: 600;
	}
	.sentinel {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		padding: 18px 0 4px;
		color: var(--muted);
		font-size: 12.5px;
	}
	@media (max-width: 1024px) {
		.tiles.masonry {
			column-count: 3;
		}
	}
	@media (max-width: 720px) {
		.tiles.masonry {
			column-count: 2;
		}
	}
	.stats {
		padding: 12px 14px;
		margin-bottom: 16px;
	}
	.stat-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
		gap: 12px;
	}
	.stat {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.stat .k {
		font-size: 12px;
		color: var(--muted);
	}
	.stat strong {
		font-size: 19px;
		line-height: 1.2;
	}
	.stat .s {
		font-size: 11.5px;
		color: var(--text-2);
	}
	.stat .s.ellipsis {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.usage {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-top: 10px;
		font-size: 11.5px;
		color: var(--text-2);
	}
	.bar {
		flex: 1;
		height: 6px;
		border-radius: 99px;
		background: var(--panel-2);
		overflow: hidden;
	}
	.bar i {
		display: block;
		height: 100%;
		background: linear-gradient(90deg, var(--primary), var(--primary-2, var(--primary)));
	}
	.more {
		margin-top: 10px;
		font-size: 12.5px;
	}
	.more summary {
		cursor: pointer;
		color: var(--text-2);
	}
	.more-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 14px;
		margin-top: 8px;
	}
	.more h4 {
		margin: 0 0 4px;
		font-size: 12px;
		color: var(--muted);
		font-weight: 600;
	}
	.more p {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		margin: 2px 0;
	}
	.more em {
		font-style: normal;
		color: var(--text-2);
	}
	.view-switch {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
	}
	.view-switch .label {
		font-size: 12px;
		color: var(--muted);
		margin-right: 2px;
	}
	.view-switch button {
		padding: 3px 10px;
		border-radius: 8px;
		border: 1px solid var(--line);
		background: #fff;
		color: var(--text-2);
		font-size: 12.5px;
		cursor: pointer;
	}
	.view-switch button.active {
		background: var(--primary);
		border-color: var(--primary);
		color: #fff;
	}
	.view-switch .divider {
		width: 1px;
		height: 14px;
		background: var(--line);
		margin: 0 2px;
	}
	.batch {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px 12px;
		margin-bottom: 14px;
		position: sticky;
		top: 8px;
		z-index: 5;
	}
	.batch-row {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}
	.batch-row strong {
		font-size: 13px;
	}
	.batch-row .search {
		flex: 1;
		min-width: 220px;
	}
	.btn.danger {
		border-color: var(--danger) !important;
		color: var(--danger) !important;
	}
	.btn.danger:hover {
		background: var(--danger) !important;
		color: #fff !important;
	}
	.tile.selectable {
		cursor: pointer;
	}
	.tile.selected {
		outline: 2px solid var(--primary);
		outline-offset: -2px;
	}
	.pick {
		position: absolute;
		top: 8px;
		right: 8px;
		width: 22px;
		height: 22px;
		border-radius: 50%;
		display: flex;
		align-items: center;
		justify-content: center;
		background: rgba(255, 255, 255, 0.9);
		border: 1px solid var(--line);
		font-size: 13px;
		font-weight: 700;
		color: #fff;
	}
	.pick.on {
		background: var(--primary);
		border-color: var(--primary);
	}
</style>
