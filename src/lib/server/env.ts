import fs from 'node:fs';
import path from 'node:path';

/**
 * 轻量 .env 加载器（服务端专用）：
 * Vite/SvelteKit 只会把 .env 注入 import.meta.env 与 $env/*，
 * 而我们需要在 `process.env` 里读取 GITHUB_TOKEN / MASTER_KEY / DATA_DIR，
 * 因此这里在模块加载时主动解析一次 .env，已存在的环境变量不会被覆盖。
 */
let loaded = false;

function parseLine(line: string): [string, string] | null {
	const trimmed = line.trim();
	if (!trimmed || trimmed.startsWith('#')) return null;
	const withoutExport = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
	const index = withoutExport.indexOf('=');
	if (index <= 0) return null;

	const key = withoutExport.slice(0, index).trim();
	let value = withoutExport.slice(index + 1).trim();
	if (
		(value.startsWith('"') && value.endsWith('"')) ||
		(value.startsWith("'") && value.endsWith("'"))
	) {
		value = value.slice(1, -1);
	}
	return key ? [key, value] : null;
}

export function loadEnvFile(): void {
	if (loaded) return;
	loaded = true;

	for (const filename of ['.env', '.env.local']) {
		const filePath = path.join(process.cwd(), filename);
		if (!fs.existsSync(filePath)) continue;
		try {
			const content = fs.readFileSync(filePath, 'utf-8');
			for (const line of content.split(/\r?\n/)) {
				const entry = parseLine(line);
				if (!entry) continue;
				const [key, value] = entry;
				if (process.env[key] === undefined) {
					process.env[key] = value;
				}
			}
		} catch (err) {
			console.warn(`[env] 读取 ${filename} 失败：${(err as Error).message}`);
		}
	}
}

loadEnvFile();
