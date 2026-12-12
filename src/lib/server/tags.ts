/** 解析逗号/空格分隔的标签，去重并去除空白 */
export function parseTags(input: string | null | undefined): string[] {
	if (!input) return [];
	return Array.from(
		new Set(
			String(input)
				.split(/[,，\s]+/)
				.map((tag) => tag.trim())
				.filter((tag) => tag.length > 0)
				.slice(0, 30)
		)
	);
}
