import type { AppConfig } from '$lib/server/config';

declare global {
	namespace App {
		interface Locals {
			config: AppConfig;
			session: boolean;
		}
	}
}

export {};
