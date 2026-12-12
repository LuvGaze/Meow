import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.config.installed) {
		throw redirect(302, '/setup');
	}
	if (locals.session) {
		throw redirect(303, '/gallery');
	}
	return {
		next: url.searchParams.get('next') ?? '/gallery'
	};
};
