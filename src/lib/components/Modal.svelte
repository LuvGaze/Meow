<script lang="ts">
	import { createEventDispatcher, onMount } from 'svelte';

	export let open = false;
	export let title = '';
	export let width = '560px';

	const dispatch = createEventDispatcher<{ close: void }>();

	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && open) {
			dispatch('close');
		}
	}

	onMount(() => {
		window.addEventListener('keydown', onKeydown);
		return () => window.removeEventListener('keydown', onKeydown);
	});

	$: if (open) {
		// 打开时阻止页面滚动
		if (typeof document !== 'undefined') document.body.style.overflow = 'hidden';
	} else if (typeof document !== 'undefined') {
		document.body.style.overflow = '';
	}

	function backdropClick(event: MouseEvent) {
		if (event.target === event.currentTarget) {
			dispatch('close');
		}
	}
</script>

{#if open}
	<div class="backdrop" on:click={backdropClick} role="presentation">
		<div class="panel" style={`--w:${width}`} role="dialog" aria-modal="true">
			<header class="head">
				<h2>{title}</h2>
				<button class="btn sm ghost" on:click={() => dispatch('close')} aria-label="关闭">✕</button>
			</header>
			<div class="body">
				<slot />
			</div>
			{#if $$slots.footer}
				<footer class="foot">
					<slot name="footer" />
				</footer>
			{/if}
		</div>
	</div>
{/if}

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 150;
		background: rgba(17, 20, 30, 0.44);
		backdrop-filter: blur(3px);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 24px;
		animation: fade 0.16s ease;
	}

	.panel {
		width: min(var(--w), 100%);
		max-height: calc(100vh - 48px);
		display: flex;
		flex-direction: column;
		background: var(--panel);
		border-radius: 18px;
		box-shadow: var(--shadow-lg);
		overflow: hidden;
		animation: pop 0.18s ease;
	}

	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 16px 18px;
		border-bottom: 1px solid var(--line);
	}

	.head h2 {
		font-size: 15.5px;
	}

	.body {
		padding: 18px;
		overflow: auto;
	}

	.foot {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		padding: 13px 18px;
		border-top: 1px solid var(--line);
		background: var(--panel-2);
	}

	@keyframes fade {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}

	@keyframes pop {
		from {
			opacity: 0;
			transform: translateY(8px) scale(0.99);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}
</style>
