import { json } from '@sveltejs/kit';
import { batchUpdateTags, deleteImage } from '$lib/server/images';
import { readMeta } from '$lib/server/meta';
import { toErrorResponse } from '$lib/server/errors';
import type { RequestHandler } from './$types';

const MAX_BATCH = 200;

function readIds(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return Array.from(new Set(value.map((item) => String(item)).filter(Boolean))).slice(0, MAX_BATCH);
}

function readTags(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return Array.from(new Set(value.map((item) => String(item).trim()).filter(Boolean)));
}

/** 批量操作：tag-add / tag-remove 一次提交完成；delete 逐条执行删除事务 */
export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
		const action = String(body.action ?? '');
		const ids = readIds(body.ids);
		if (ids.length === 0) {
			return json({ error: '请先选择图片' }, { status: 400 });
		}

		if (action === 'tag-add' || action === 'tag-remove') {
			const tags = readTags(body.tags);
			if (tags.length === 0) {
				return json({ error: '请填写标签' }, { status: 400 });
			}
			const result =
				action === 'tag-add'
					? await batchUpdateTags(ids, tags, [])
					: await batchUpdateTags(ids, [], tags);
			return json(result);
		}

		if (action === 'delete') {
			const deleted: string[] = [];
			const failed: { id: string; error: string }[] = [];
			for (const id of ids) {
				try {
					await deleteImage(id, null);
					deleted.push(id);
				} catch (err) {
					failed.push({ id, error: toErrorResponse(err).message });
				}
			}
			const snapshot = await readMeta(true).catch(() => null);
			return json({ deleted, failed, metaSha: snapshot?.sha ?? null });
		}

		return json({ error: `不支持的批量操作：${action}` }, { status: 400 });
	} catch (err) {
		const { status, message } = toErrorResponse(err);
		return json({ error: message }, { status });
	}
};
