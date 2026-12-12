<script lang="ts">
	import { createEventDispatcher } from 'svelte';
	import Modal from '$lib/components/Modal.svelte';
	import { buildLinks, copyText, formatBytes, formatDate, parseTags } from '$lib/client/utils';
	import type { PublicImage } from '$lib/types';

	export let open = false;
	export let image: PublicImage | null = null;
	export let origin = '';
	export let imageRoute = '';
	export let metaSha: string | null = null;

	const dispatch = createEventDispatcher<{
		close: void;
		saved: { image: PublicImage; metaSha: string };
		deleted: { metaSha: string };
		retried: { metaSha: string; id: string };
		toast: { type: 'ok' | 'error' | 'info'; text: string };
	}>();

	let title = '';
	let description = '';
	let tagsInput = '';
	let saving = false;
	let deleting = false;
	let confirmDelete = false;
	let retrying = false;
	let errorMessage = '';

	let currentId = '';

	$: if (image && image.id !== currentId) {
		currentId = image.id;
		title = image.title;
		description = image.description;
		tagsInput = image.tags.join(', ');
		confirmDelete = false;
		errorMessage = '';
	}

	$: links = image ? buildLinks(origin, imageRoute, image.path, title || image.filename) : null;

	async function copy(value: string, label: string) {
		const ok = await copyText(value);
		dispatch('toast', { type: ok ? 'ok' : 'error', text: ok ? `已复制${label}` : '复制失败，请手动选择' });
	}

	async function save() {
		if (!image || saving) return;
		saving = true;
		errorMessage = '';
		try {
			const response = await fetch(`/api/images/${image.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					title,
					description,
					tags: parseTags(tagsInput),
					metaSha
				})
			});
			const result = await response.json().catch(() => ({}));
			if (response.status === 409) {
				errorMessage = '元数据已被其他操作修改，请关闭弹窗刷新页面后重试';
				return;
			}
			if (!response.ok) {
				errorMessage = result.error ?? '保存失败';
				return;
			}
			dispatch('saved', { image: result.image, metaSha: result.metaSha });
			dispatch('toast', { type: 'ok', text: '图片信息已保存并提交到仓库' });
		} catch (err) {
			errorMessage = (err as Error).message;
		} finally {
			saving = false;
		}
	}

	async function remove() {
		if (!image || deleting) return;
		if (!confirmDelete) {
			confirmDelete = true;
			return;
		}
		deleting = true;
		errorMessage = '';
		try {
			const response = await fetch(`/api/images/${image.id}`, {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ metaSha })
			});
			const result = await response.json().catch(() => ({}));
			if (!response.ok) {
				errorMessage = result.error ?? '删除失败';
				return;
			}
			dispatch('deleted', { metaSha: result.metaSha ?? metaSha ?? '' });
			dispatch('toast', { type: 'ok', text: '图片已删除' });
			dispatch('close');
		} catch (err) {
			errorMessage = (err as Error).message;
		} finally {
			deleting = false;
			confirmDelete = false;
		}
	}

	async function retry() {
		if (!image || retrying) return;
		retrying = true;
		errorMessage = '';
		try {
			const response = await fetch(`/api/images/${image.id}/retry`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ metaSha })
			});
			const result = await response.json().catch(() => ({}));
			if (!response.ok) {
				errorMessage = result.error ?? '重试失败';
				return;
			}
			dispatch('retried', { metaSha: result.metaSha ?? metaSha ?? '', id: image.id });
			dispatch('toast', { type: 'ok', text: '已重试删除并清理元数据' });
			dispatch('close');
		} catch (err) {
			errorMessage = (err as Error).message;
		} finally {
			retrying = false;
		}
	}
</script>

<Modal {open} title="图片详情" width="900px" on:close={() => dispatch('close')}>
	{#if image && links}
		<div class="detail">
			<div class="preview">
				<img src={links.url} alt={image.title || image.filename} />
			</div>

			<div class="panel">
				<div class="info">
					<span class="mono path">{image.path}</span>
					<span class="muted small">
						{formatBytes(image.size)} · {formatDate(image.createdAt)}
					</span>
					{#if image.status === 'inconsistent'}
						<span class="badge danger">数据不一致</span>
					{:else if image.status === 'deleting'}
						<span class="badge warn">删除中</span>
					{/if}
				</div>

				{#if image.status === 'inconsistent'}
					<div class="alert error">
						删除过程出错：{image.lastError ?? '未知错误'}
						<div class="retry">
							<button class="btn sm danger" on:click={retry} disabled={retrying}>
								{#if retrying}<span class="spin"></span>{/if}
								一键重试
							</button>
						</div>
					</div>
				{/if}

				<div class="field">
					<span class="label">标题</span>
					<input type="text" bind:value={title} placeholder="用于 Markdown alt 与外链标题" />
				</div>

				<div class="field">
					<span class="label">描述</span>
					<textarea bind:value={description} placeholder="补充图片说明" />
				</div>

				<div class="field">
					<span class="label">标签</span>
					<input type="text" bind:value={tagsInput} placeholder="用逗号或空格分隔" />
				</div>

				<div class="copy-block">
					<div class="copy-row">
						<span class="copy-label">外链</span>
						<span class="mono copy-value">{links.url}</span>
						<button class="btn sm" on:click={() => copy(links.url, '外链')}>复制</button>
					</div>
					<div class="copy-row">
						<span class="copy-label">Markdown</span>
						<span class="mono copy-value">{links.markdown}</span>
						<button class="btn sm" on:click={() => copy(links.markdown, ' Markdown')}>复制</button>
					</div>
					<div class="copy-row">
						<span class="copy-label">HTML</span>
						<span class="mono copy-value">{links.html}</span>
						<button class="btn sm" on:click={() => copy(links.html, ' HTML')}>复制</button>
					</div>
				</div>

				{#if errorMessage}
					<div class="alert error">{errorMessage}</div>
				{/if}

				<div class="actions">
					<button class="btn primary" on:click={save} disabled={saving || deleting}>
						{#if saving}<span class="spin"></span>{/if}
						保存修改
					</button>
					{#if confirmDelete}
						<div class="confirm">
							<span>确定删除这张图片？该操作会删除仓库文件。</span>
							<button class="btn sm danger" on:click={remove} disabled={deleting}>
								{#if deleting}<span class="spin"></span>{/if}
								确认删除
							</button>
							<button class="btn sm ghost" on:click={() => (confirmDelete = false)}>取消</button>
						</div>
					{:else}
						<button class="btn danger" on:click={remove}>删除图片</button>
					{/if}
				</div>
			</div>
		</div>
	{/if}
</Modal>

<style>
	.detail {
		display: grid;
		grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
		gap: 18px;
		align-items: start;
	}

	.preview {
		border-radius: 12px;
		overflow: hidden;
		background: repeating-conic-gradient(#f1f2f8 0% 25%, #fafbfe 0% 50%) 50% / 18px 18px;
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 240px;
	}

	.preview img {
		max-width: 100%;
		max-height: 62vh;
		display: block;
	}

	.panel {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.info {
		display: flex;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
	}

	.path {
		color: var(--text-2);
		word-break: break-all;
	}

	.small {
		font-size: 12px;
	}

	.copy-block {
		border: 1px solid var(--line);
		border-radius: 10px;
		overflow: hidden;
	}

	.copy-row {
		display: grid;
		grid-template-columns: 74px 1fr auto;
		gap: 8px;
		align-items: center;
		padding: 8px 10px;
		background: var(--panel-2);
	}

	.copy-row + .copy-row {
		border-top: 1px solid var(--line);
	}

	.copy-label {
		font-size: 12px;
		color: var(--muted);
	}

	.copy-value {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text-2);
	}

	.actions {
		display: flex;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
		margin-top: 2px;
	}

	.confirm {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
		padding: 8px 10px;
		border-radius: 10px;
		background: var(--danger-soft);
		color: #a32a32;
		font-size: 12.5px;
	}

	.retry {
		margin-top: 8px;
	}

	@media (max-width: 760px) {
		.detail {
			grid-template-columns: 1fr;
		}
	}
</style>
