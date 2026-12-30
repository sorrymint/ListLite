export type TaskPriority = 'low' | 'medium' | 'high';

export const TASK_BODY_LIMIT = 10_000;

export interface TaskDetailsInput {
	title: string;
	body: string;
	priority: TaskPriority;
	due_on: string | null;
	due_at: string | null;
	lock_token: string;
}

export function isUuid(value: unknown): value is string {
	return (
		typeof value === 'string' &&
		/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
	);
}

function isCalendarDate(value: string): boolean {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (!match) return false;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	if (year < 1 || month < 1 || month > 12 || day < 1) return false;
	const days = [
		31,
		year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28,
		31,
		30,
		31,
		30,
		31,
		31,
		30,
		31,
		30,
		31
	];
	return day <= days[month - 1];
}

function isTimestamp(value: string): boolean {
	const match =
		/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/i.exec(value);
	if (!match || !isCalendarDate(match[1])) return false;
	if (Number(match[2]) > 23 || Number(match[3]) > 59 || Number(match[4]) > 59) return false;
	const zone = match[5];
	if (zone.toUpperCase() !== 'Z') {
		const hours = Number(zone.slice(1, 3));
		const minutes = Number(zone.slice(4, 6));
		if (hours > 14 || minutes > 59 || (hours === 14 && minutes !== 0)) return false;
	}
	return Number.isFinite(Date.parse(value));
}

export function validateTaskDetails(
	value: unknown
): { data: TaskDetailsInput; error?: never } | { data?: never; error: string } {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return { error: 'Invalid task details.' };
	}
	const input = value as Record<string, unknown>;
	if (typeof input.title !== 'string' || !input.title.trim()) {
		return { error: 'Task title is required.' };
	}
	if (input.title.includes('\0')) return { error: 'Task title contains an invalid character.' };
	if (input.title.trim().length > 500)
		return { error: 'Task title must be 500 characters or less.' };
	if (typeof input.body !== 'string' || Array.from(input.body).length > TASK_BODY_LIMIT) {
		return { error: 'Description must be 10,000 characters or less.' };
	}
	if (input.body.includes('\0')) return { error: 'Description contains an invalid character.' };
	if (input.priority !== 'low' && input.priority !== 'medium' && input.priority !== 'high') {
		return { error: 'Invalid priority.' };
	}
	if (
		input.due_on !== null &&
		(typeof input.due_on !== 'string' || !isCalendarDate(input.due_on))
	) {
		return { error: 'Invalid due date.' };
	}
	if (input.due_at !== null && (typeof input.due_at !== 'string' || !isTimestamp(input.due_at))) {
		return { error: 'Invalid due time.' };
	}
	if (input.due_on !== null && input.due_at !== null) {
		return { error: 'Choose a date with or without a time, not both.' };
	}
	if (!isUuid(input.lock_token)) return { error: 'Invalid edit lock.' };
	return {
		data: {
			title: input.title.trim(),
			body: input.body,
			priority: input.priority,
			due_on: input.due_on,
			due_at: input.due_at,
			lock_token: input.lock_token
		}
	};
}
