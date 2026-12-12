import adapterNode from '@sveltejs/adapter-node';
import adapterVercel from '@sveltejs/adapter-vercel';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

// Vercel 构建时会注入 VERCEL=1：此时产出 Serverless 函数；
// 其余场景（Docker / 本机）仍然产出 adapter-node 的 build/ 目录。
const isVercel = Boolean(process.env.VERCEL);

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		adapter: isVercel
			? // 不固定 runtime：跟随 Vercel 项目里选择的 Node 版本（如 22.x / 24.x / 26.x），
				// 写死版本会在该版本停产后报「自定义运行时已停产」
				adapterVercel()
			: adapterNode({ out: 'build' }),
		// 同源校验统一在 hooks.server.ts 中完成（CORS 仅放行自身域名），
		// 这里关闭内置 CSRF 检查，以便 curl / 自动化部署脚本等非浏览器客户端调用后台接口。
		csrf: { checkOrigin: false }
	}
};

export default config;
