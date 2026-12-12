/**
 * 统一的业务异常类型：将「HTTP 状态码 + 用户可读提示」一起抛出，
 * 接口层捕获后原样返回，避免各处的错误处理散落、静默吞掉报错。
 */
export class AppError extends Error {
	status: number;

	constructor(status: number, message: string) {
		super(message);
		this.name = 'AppError';
		this.status = status;
	}
}

/** 元数据并发冲突（文件 SHA 不一致） */
export class ConflictError extends AppError {
	constructor(message = '元数据已被其他操作修改，请刷新页面后重试') {
		super(409, message);
		this.name = 'ConflictError';
	}
}

/** meta/images.json 解析失败，需要回滚备份 */
export class MetaParseError extends AppError {
	constructor(message = '元数据 JSON 解析失败，请回滚最近的备份') {
		super(500, message);
		this.name = 'MetaParseError';
	}
}

/** 将任意异常转换为可返回给前端的状态码与提示 */
export function toErrorResponse(err: unknown): { status: number; message: string } {
	if (err instanceof AppError) {
		return { status: err.status, message: err.message };
	}
	if (err instanceof Error) {
		return { status: 500, message: err.message || '服务器内部错误' };
	}
	return { status: 500, message: '服务器内部错误' };
}
