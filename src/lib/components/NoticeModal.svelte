<script lang="ts">
	import { createEventDispatcher, onMount } from 'svelte';
	import { APP_VERSION } from '$lib/version';

	export let notice: {
		digest: string;
		body: string;
		force: boolean;
		minReadSeconds: number;
		confirmText: string;
	};
	/** 由父组件（顶栏「公告」按钮）打开时置为 true */
	export let forceOpen = false;

	const dispatch = createEventDispatcher<{ closed: void }>();

	let open = true;
	/** 手动打开时不再强制阅读，可随时关闭 */
	let manual = false;
	let remaining = Math.max(notice.minReadSeconds, 0);
	let input = '';
	let timer: ReturnType<typeof setInterval> | null = null;

	const storageKey = `meow:notice:${notice.digest || 'latest'}`;

	/** 自动弹窗时才执行强制规则；手动查看可自由关闭 */
	const enforcing = () => notice.force && !manual;

	$: if (forceOpen && !open) {
		open = true;
		manual = true;
	}

	/** 极简 Markdown 渲染：标题、列表、引用、代码块、粗体、行内代码、链接 */
	function renderMarkdown(markdown: string): string {
		const escape = (text: string) =>
			text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

		const inline = (text: string) =>
			escape(text)
				.replace(/`([^`]+)`/g, '<code>$1</code>')
				.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
				.replace(
					/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
					'<a href="$2" target="_blank" rel="noreferrer">$1</a>'
				);

		const lines = markdown.replace(/\r\n/g, '\n').split('\n');
		const html: string[] = [];
		let listType: 'ul' | 'ol' | null = null;
		let inCode = false;
		let paragraph: string[] = [];

		const flushParagraph = () => {
			if (paragraph.length > 0) {
				html.push(`<p>${inline(paragraph.join(' '))}</p>`);
				paragraph = [];
			}
		};
		const closeList = () => {
			if (listType) {
				html.push(`</${listType}>`);
				listType = null;
			}
		};

		for (const line of lines) {
			if (line.trim().startsWith('```')) {
				flushParagraph();
				closeList();
				html.push(inCode ? '</code></pre>' : '<pre><code>');
				inCode = !inCode;
				continue;
			}
			if (inCode) {
				html.push(`${escape(line)}\n`);
				continue;
			}

			const heading = /^(#{1,3})\s+(.*)$/.exec(line);
			if (heading) {
				flushParagraph();
				closeList();
				const level = heading[1].length + 2;
				html.push(`<h${level}>${inline(heading[2])}</h${level}>`);
				continue;
			}

			const unordered = /^\s*[-*]\s+(.*)$/.exec(line);
			const ordered = /^\s*\d+\.\s+(.*)$/.exec(line);
			if (unordered || ordered) {
				flushParagraph();
				const nextType = unordered ? 'ul' : 'ol';
				if (listType !== nextType) {
					closeList();
					html.push(`<${nextType}>`);
					listType = nextType;
				}
				html.push(`<li>${inline((unordered ?? ordered)?.[1] ?? '')}</li>`);
				continue;
			}

			const quote = /^>\s?(.*)$/.exec(line);
			if (quote) {
				flushParagraph();
				closeList();
				html.push(`<blockquote>${inline(quote[1])}</blockquote>`);
				continue;
			}

			if (!line.trim()) {
				flushParagraph();
				closeList();
				continue;
			}

			closeList();
			paragraph.push(line.trim());
		}

		flushParagraph();
		closeList();
		if (inCode) html.push('</code></pre>');
		return html.join('\n');
	}

	const needConfirm = notice.confirmText.length > 0;
	const canConfirm = () =>
		remaining <= 0 && (!needConfirm || input.trim() === notice.confirmText.trim());

	onMount(() => {
		try {
			if (localStorage.getItem(storageKey) === '1') {
				open = false;
				return;
			}
		} catch {
			/* 隐私模式下忽略 */
		}
		if (remaining > 0) {
			timer = setInterval(() => {
				remaining -= 1;
				if (remaining <= 0 && timer) {
					clearInterval(timer);
					timer = null;
				}
			}, 1000);
		}
	});

	function close() {
		if (enforcing() && !canConfirm()) return;
		try {
			localStorage.setItem(storageKey, '1');
		} catch {
			/* ignore */
		}
		open = false;
		forceOpen = false;
		manual = false;
		dispatch('closed');
	}
</script>

{#if open}
	<div class="notice-mask" role="presentation">
		<div class="notice-card" role="dialog" aria-modal="true" aria-label="公告">
			<header>
				<h2>站点公告</h2>
				{#if !enforcing()}
					<button class="close" on:click={close} aria-label="关闭公告">×</button>
				{/if}
			</header>

			<div class="notice-body">
				{@html renderMarkdown(notice.body)}
			</div>

			{#if enforcing() && needConfirm}
				<label class="confirm">
					<span>请输入「{notice.confirmText}」以继续</span>
					<input type="text" bind:value={input} placeholder={notice.confirmText} />
				</label>
			{/if}
			<footer>
				<span class="count">
					版本 v{APP_VERSION}
					{#if enforcing()}· {remaining > 0 ? `请阅读 ${remaining} 秒` : '阅读完毕'}{/if}
				</span>
				{#if enforcing()}
					<button class="btn primary" on:click={close} disabled={!canConfirm()}>
						{needConfirm ? '确认并关闭' : '我已知晓'}
					</button>
				{:else}
					<button class="btn" on:click={close}>关闭</button>
				{/if}
			</footer>
		</div>
	</div>
{/if}

<style>
	.notice-mask {
		position: fixed;
		inset: 0;
		z-index: 90;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 20px;
		background: rgba(15, 23, 42, 0.55);
		backdrop-filter: blur(2px);
	}
	.notice-card {
		width: min(640px, 100%);
		max-height: min(80vh, 720px);
		display: flex;
		flex-direction: column;
		border-radius: 16px;
		background: var(--surface, #fff);
		box-shadow: 0 24px 60px rgba(15, 23, 42, 0.28);
		overflow: hidden;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 16px 20px;
		border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.08));
	}
	header h2 {
		margin: 0;
		font-size: 16px;
	}
	.close {
		border: none;
		background: none;
		font-size: 22px;
		line-height: 1;
		cursor: pointer;
		color: var(--text-2, #6b7280);
	}
	.notice-body {
		padding: 16px 20px;
		overflow-y: auto;
		font-size: 14px;
		line-height: 1.75;
		color: var(--text-1, #111827);
	}
	.notice-body :global(h3),
	.notice-body :global(h4),
	.notice-body :global(h5) {
		margin: 16px 0 8px;
		font-size: 15px;
	}
	.notice-body :global(p) {
		margin: 8px 0;
	}
	.notice-body :global(ul),
	.notice-body :global(ol) {
		margin: 8px 0;
		padding-left: 22px;
	}
	.notice-body :global(blockquote) {
		margin: 10px 0;
		padding: 8px 12px;
		border-left: 3px solid var(--accent, #6366f1);
		background: var(--surface-2, rgba(0, 0, 0, 0.04));
		color: var(--text-2, #4b5563);
	}
	.notice-body :global(pre) {
		padding: 12px;
		border-radius: 8px;
		background: rgba(15, 23, 42, 0.06);
		overflow-x: auto;
	}
	.notice-body :global(code) {
		padding: 1px 5px;
		border-radius: 4px;
		background: rgba(15, 23, 42, 0.06);
		font-size: 12px;
	}
	.notice-body :global(a) {
		color: var(--accent, #4f46e5);
	}
	.confirm {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 0 20px 12px;
		font-size: 13px;
		color: var(--text-2, #4b5563);
	}
	.confirm input {
		padding: 8px 10px;
		border: 1px solid var(--border, rgba(0, 0, 0, 0.15));
		border-radius: 8px;
		font-size: 14px;
	}
	footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 12px 20px 16px;
		border-top: 1px solid var(--border, rgba(0, 0, 0, 0.08));
	}
	.count {
		font-size: 12px;
		color: var(--text-2, #6b7280);
	}
</style>
