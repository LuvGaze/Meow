import { json } from '@sveltejs/kit';
import { deleteImage, updateImage } from '$lib/server/images';
import { parseTags } from '$lib/server/tags';
import { toErrorResponse } from '$lib/server/errors';
import type { RequestHandler } from './$types';

function readMetaSha(body: Record<string, unknown>): string | null {
	const value = body.metaSha;
	return value === null || value === undefined || value === '' ? null : String(value);
}

/** 编辑图片元数据（标题 / 描述 / 标签） */
export const PATCH: RequestHandler = async ({ params, request }) => {
	try {
		const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
		const tagsInput = body.tags;
		const tags = Array.isArray(tagsInput)
			? tagsInput.map((tag) => String(tag)).filter(Boolean)
			: parseTags(String(tagsInput ?? ''));

		const result = await updateImage(String(params.id), {
			title: String(body.title ?? ''),
			description: String(body.description ?? ''),
			tags,
			metaSha: readMetaSha(body)
		});
		return json(result);
	} catch (err) {
		const { status, message } = toErrorResponse(err);
		return json({ error: message }, { status });
	}
};

/** 删除图片：先更新元数据，再删除仓库文件，失败会标记数据不一致 */
export const DELETE: RequestHandler = async ({ params, request }) => {
	try {
		const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
		const result = await deleteImage(String(params.id), readMetaSha(body));
		return json({ ok: true, ...result });
	} catch (err) {
		const { status, message } = toErrorResponse(err);
		return json({ error: message }, { status });
	}
};
