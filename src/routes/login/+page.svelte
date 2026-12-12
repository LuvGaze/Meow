<script lang="ts">
	import { goto } from '$app/navigation';
	import type { PageData } from './$types';

	export let data: PageData;

	let username = '';
	let password = '';
	let busy = false;
	let errorMessage = '';

	async function submit() {
		if (busy) return;
		if (!username.trim() || !password) {
			errorMessage = '请输入账号与密码';
			return;
		}
		busy = true;
		errorMessage = '';
		try {
			const response = await fetch('/api/auth/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ username: username.trim(), password })
			});
			const result = await response.json().catch(() => ({}));
			if (!response.ok) {
				errorMessage = result.error ?? '登录失败，请稍后重试';
				return;
			}
			const next = data.next && data.next.startsWith('/') ? data.next : '/gallery';
			await goto(next, { invalidateAll: true });
		} catch (err) {
			errorMessage = (err as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>登录 · 喵唔喵图床</title>
</svelte:head>

<div class="auth">
	<div class="auth-card card">
		<div class="head">
			<div class="logo">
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
			</div>
			<h1>管理员登录</h1>
			<p class="muted">使用初始化向导中设置的账号与密码登录</p>
		</div>

		<form on:submit|preventDefault={submit} class="body">
			<div class="field">
				<span class="label">账号</span>
				<input
					type="text"
					bind:value={username}
					placeholder="默认 admin"
					autocomplete="username"
				/>
			</div>

			<div class="field">
				<span class="label">密码</span>
				<input
					type="password"
					bind:value={password}
					placeholder="请输入密码"
					autocomplete="current-password"
				/>
			</div>

			{#if errorMessage}
				<div class="alert error">{errorMessage}</div>
			{/if}

			<button class="btn primary submit" type="submit" disabled={busy}>
				{#if busy}<span class="spin"></span>{/if}
				登录
			</button>
		</form>
	</div>
</div>

<style>
	.auth {
		min-height: 100vh;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 24px;
		background:
			radial-gradient(circle at 18% 12%, rgba(91, 91, 214, 0.14), transparent 42%),
			radial-gradient(circle at 82% 84%, rgba(31, 157, 107, 0.1), transparent 46%),
			var(--bg);
	}

	.auth-card {
		width: 100%;
		max-width: 380px;
		padding: 28px 26px 24px;
		box-shadow: var(--shadow);
	}

	.head {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		text-align: center;
		margin-bottom: 20px;
	}

	.logo {
		width: 44px;
		height: 44px;
		color: var(--primary);
		margin-bottom: 4px;
	}

	.logo svg {
		width: 100%;
		height: 100%;
	}

	.head h1 {
		font-size: 18px;
	}

	.head p {
		font-size: 12.5px;
	}

	.body {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.field {
		margin-bottom: 0;
	}

	.submit {
		width: 100%;
		padding: 10px;
	}
</style>
