import crypto from 'node:crypto';
import fs from 'node:fs';
import { IS_SERVERLESS, MASTER_KEY_PATH, SECRET_PATH, ensureDataDir } from './config';

/**
 * 主密钥：优先使用环境变量 MASTER_KEY（Serverless 场景），
 * 其次读取 data/master.key，都没有时自动生成并落盘（持久磁盘场景）。
 * 密钥仅存在于服务端内存/受限文件中，绝不下发前端、不打印日志。
 */
let keyCache: Buffer | null = null;

function parseKey(value: string): Buffer {
	const trimmed = value.trim();
	if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
		return Buffer.from(trimmed, 'hex');
	}
	const b64 = Buffer.from(trimmed, 'base64');
	if (b64.length === 32) {
		return b64;
	}
	return crypto.createHash('sha256').update(trimmed).digest();
}

export function getMasterKey(): Buffer {
	if (keyCache) return keyCache;

	const envKey = process.env.MASTER_KEY;
	if (envKey && envKey.trim()) {
		keyCache = parseKey(envKey);
		return keyCache;
	}

	try {
		if (fs.existsSync(MASTER_KEY_PATH)) {
			const raw = fs.readFileSync(MASTER_KEY_PATH, 'utf-8').trim();
			if (raw) {
				keyCache = parseKey(raw);
				return keyCache;
			}
		}
	} catch {
		/* 读取失败时继续走生成流程 */
	}

	const generated = crypto.randomBytes(32);
	if (IS_SERVERLESS) {
		console.warn('[security] 检测到 Serverless 环境但未配置 MASTER_KEY：每次冷启动都会重新生成主密钥，登录态会失效、已保存的 Token 也无法解密，请在环境变量中固定 MASTER_KEY');
	}
	try {
		ensureDataDir();
		fs.writeFileSync(MASTER_KEY_PATH, generated.toString('hex'), { encoding: 'utf-8', mode: 0o600 });
		try {
			fs.chmodSync(MASTER_KEY_PATH, 0o600);
		} catch {
			/* ignore */
		}
	} catch {
		console.warn('[security] 无法写入 data/master.key，主密钥仅保存在内存中，重启后 Token 需要重新配置（Serverless 请配置 MASTER_KEY 环境变量）');
	}
	keyCache = generated;
	return keyCache;
}

/** AES-256-CBC 加密，输出格式：v1:<iv hex>:<密文 base64> */
export function encryptSecret(plaintext: string): string {
	const key = getMasterKey();
	const iv = crypto.randomBytes(16);
	const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
	const encrypted = Buffer.concat([cipher.update(plaintext, 'utf-8'), cipher.final()]);
	return `v1:${iv.toString('hex')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(payload: string): string {
	const [version, ivHex, data] = payload.split(':');
	if (version !== 'v1' || !ivHex || !data) {
		throw new Error('密文格式不正确');
	}
	const key = getMasterKey();
	const decipher = crypto.createDecipheriv('aes-256-cbc', key, Buffer.from(ivHex, 'hex'));
	const decrypted = Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]);
	return decrypted.toString('utf-8');
}

interface SecretFile {
	githubToken?: string;
	updatedAt?: string;
}

export function readSecretFile(): SecretFile {
	try {
		const raw = fs.readFileSync(SECRET_PATH, 'utf-8');
		const parsed = JSON.parse(raw);
		return parsed && typeof parsed === 'object' ? parsed : {};
	} catch {
		return {};
	}
}

export function writeSecretFile(patch: SecretFile): void {
	const current = readSecretFile();
	const next: SecretFile = { ...current, ...patch, updatedAt: new Date().toISOString() };
	ensureDataDir();
	const tmp = `${SECRET_PATH}.tmp`;
	fs.writeFileSync(tmp, `${JSON.stringify(next, null, '\t')}\n`, { encoding: 'utf-8', mode: 0o600 });
	try {
		fs.chmodSync(tmp, 0o600);
	} catch {
		/* ignore */
	}
	fs.renameSync(tmp, SECRET_PATH);
	try {
		fs.chmodSync(SECRET_PATH, 0o600);
	} catch {
		/* ignore */
	}
}

/** 保存 GitHub Token（加密后写入 data/secret.json） */
export function saveGithubToken(token: string): void {
	writeSecretFile({ githubToken: encryptSecret(token) });
}

/** 读取 GitHub Token：环境变量优先（Serverless），否则在内存中解密 */
export function getGithubToken(): string {
	const envToken = process.env.GITHUB_TOKEN;
	if (envToken && envToken.trim()) {
		return envToken.trim();
	}
	const secret = readSecretFile();
	if (!secret.githubToken) {
		return '';
	}
	try {
		return decryptSecret(secret.githubToken);
	} catch {
		console.warn('[security] GitHub Token 解密失败，请重新在初始化向导/环境变量中配置');
		return '';
	}
}

export function hasGithubToken(): boolean {
	return getGithubToken().length > 0;
}
