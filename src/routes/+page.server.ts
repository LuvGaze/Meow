import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.config.installed) {
		throw redirect(302, '/setup');
	}
	throw redirect(303, locals.session ? '/gallery' : '/login');
};
