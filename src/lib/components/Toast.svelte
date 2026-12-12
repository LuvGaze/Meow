<script lang="ts">
	import type { ToastItem } from '$lib/client/toast';

	export let items: ToastItem[] = [];
	export let onDismiss: ((id: number) => void) | undefined = undefined;
</script>

<div class="toasts">
	{#each items as item (item.id)}
		<div class="toast {item.type}" role="status">
			<span class="dot"></span>
			<span class="text">{item.text}</span>
			{#if onDismiss}
				<button class="close" on:click={() => onDismiss?.(item.id)} aria-label="关闭">×</button>
			{/if}
		</div>
	{/each}
</div>

<style>
	.toasts {
		position: fixed;
		right: 20px;
		bottom: 20px;
		z-index: 200;
		display: flex;
		flex-direction: column;
		gap: 8px;
		max-width: min(420px, calc(100vw - 40px));
	}

	.toast {
		display: flex;
		align-items: flex-start;
		gap: 9px;
		padding: 11px 14px;
		background: #fff;
		border: 1px solid var(--line);
		border-radius: 12px;
		box-shadow: var(--shadow);
		font-size: 13px;
		line-height: 1.5;
		animation: slide-in 0.18s ease;
	}

	.dot {
		width: 8px;
		height: 8px;
		border-radius: 99px;
		margin-top: 6px;
		flex: none;
	}

	.toast.ok .dot {
		background: var(--ok);
	}

	.toast.error .dot {
		background: var(--danger);
	}

	.toast.info .dot {
		background: var(--primary);
	}

	.text {
		flex: 1;
		color: var(--text-2);
		word-break: break-word;
	}

	.close {
		border: none;
		background: transparent;
		color: var(--muted);
		cursor: pointer;
		font-size: 16px;
		line-height: 1;
		padding: 0 2px;
	}

	@keyframes slide-in {
		from {
			opacity: 0;
			transform: translateY(6px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}
</style>
