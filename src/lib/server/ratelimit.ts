/**
 * 登录失败限流：同一 IP 10 分钟内失败 5 次即锁定。
 * 单实例内存计数，足够覆盖单人图床的使用场景。
 */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES = 5;

const failures = new Map<string, number[]>();

function prune(now: number): void {
	for (const [ip, timestamps] of failures) {
		const kept = timestamps.filter((ts) => now - ts < WINDOW_MS);
		if (kept.length === 0) {
			failures.delete(ip);
		} else {
			failures.set(ip, kept);
		}
	}
}

export interface LockState {
	locked: boolean;
	retryAfterSeconds: number;
	remainingAttempts: number;
}

export function checkLock(ip: string): LockState {
	const now = Date.now();
	prune(now);
	const timestamps = failures.get(ip) ?? [];
	if (timestamps.length >= MAX_FAILURES) {
		const oldest = timestamps[0];
		const retryAfterSeconds = Math.max(1, Math.ceil((WINDOW_MS - (now - oldest)) / 1000));
		return { locked: true, retryAfterSeconds, remainingAttempts: 0 };
	}
	return { locked: false, retryAfterSeconds: 0, remainingAttempts: MAX_FAILURES - timestamps.length };
}

export function recordFailure(ip: string): void {
	const now = Date.now();
	const timestamps = (failures.get(ip) ?? []).filter((ts) => now - ts < WINDOW_MS);
	timestamps.push(now);
	failures.set(ip, timestamps);
}

export function clearFailures(ip: string): void {
	failures.delete(ip);
}
