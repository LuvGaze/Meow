import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		adapter: adapter({ out: 'build' }),
		// 同源校验统一在 hooks.server.ts 中完成（CORS 仅放行自身域名），
		// 这里关闭内置 CSRF 检查，以便 curl / 自动化部署脚本等非浏览器客户端调用后台接口。
		csrf: { checkOrigin: false }
	}
};

export default config;
