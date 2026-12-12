import { json } from '@sveltejs/kit';
import { loadConfig } from '$lib/server/config';
import { AppError, toErrorResponse } from '$lib/server/errors';
import { uploadImage } from '$lib/server/images';
import { buildImageUrl } from '$lib/server/paths';
import { parseTags } from '$lib/server/tags';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, url }) => {
	try {
		const config = loadConfig();
		const form = await request.formData();
		const file = form.get('file');
		if (!(file instanceof File)) {
			throw new AppError(400, '缺少上传文件');
		}

		const metaShaRaw = form.get('metaSha');
		const result = await uploadImage({
			file,
			md5: String(form.get('md5') ?? '').trim(),
			pathInput: String(form.get('path') ?? ''),
			title: String(form.get('title') ?? ''),
			description: String(form.get('description') ?? ''),
			tags: parseTags(String(form.get('tags') ?? '')),
			metaSha: metaShaRaw === null || String(metaShaRaw) === '' ? null : String(metaShaRaw)
		});

		return json({
			deduped: result.deduped,
			image: result.image,
			metaSha: result.metaSha,
			url: buildImageUrl(config.siteUrl, url.origin, config.imageRoute, result.image.path)
		});
	} catch (err) {
		const { status, message } = toErrorResponse(err);
		return json({ error: message }, { status });
	}
};
