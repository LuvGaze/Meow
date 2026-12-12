/** 前后端共享的图片数据结构（仅类型，不含任何服务端逻辑） */
export type ImageStatus = 'ok' | 'deleting' | 'inconsistent';

export interface PublicImage {
	id: string;
	path: string;
	filename: string;
	size: number;
	md5: string;
	title: string;
	description: string;
	tags: string[];
	createdAt: string;
	updatedAt: string;
	status: ImageStatus;
	lastError?: string;
}

export interface CdnEntry {
	name: string;
	url: string;
}
