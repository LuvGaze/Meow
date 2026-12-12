<script lang="ts">
	import { page } from '$app/stores';
</script>

<div class="wrap">
	<div class="code">{$page.status}</div>
	<h1>{$page.error?.message ?? '出错了'}</h1>
	<p class="muted">请求的页面无法访问，请检查地址或返回首页。</p>
	<a class="btn primary" href="/">返回首页</a>
</div>

<style>
	.wrap {
		max-width: 520px;
		margin: 0 auto;
		padding: 120px 24px;
		text-align: center;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 12px;
	}

	.code {
		font-size: 56px;
		font-weight: 800;
		letter-spacing: -0.04em;
		color: var(--primary);
		opacity: 0.85;
		line-height: 1;
	}

	h1 {
		font-size: 20px;
	}

	.btn {
		margin-top: 8px;
	}
</style>
