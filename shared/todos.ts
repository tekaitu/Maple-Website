export const TODO_SCOPES = ['personal', 'staff'] as const;
export type TodoScope = (typeof TODO_SCOPES)[number];

export const TODO_STATUSES = ['todo', 'in_progress', 'blocked', 'completed'] as const;
export type TodoStatus = (typeof TODO_STATUSES)[number];

export const TODO_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type TodoPriority = (typeof TODO_PRIORITIES)[number];

export const TODO_BUCKETS = ['all', 'overdue', 'upcoming', 'completed'] as const;
export type TodoBucket = (typeof TODO_BUCKETS)[number];

export const TODO_STATUS_LABELS: Record<TodoStatus, string> = {
  todo: 'To Do',
  in_progress: 'In Progress',
  blocked: 'Blocked',
  completed: 'Completed',
};

export const TODO_PRIORITY_LABELS: Record<TodoPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export interface TodoNoteDto {
  id: string;
  todoId: string;
  authorUserId: string;
  authorName: string;
  body: string;
  createdAtIso: string;
}

export interface TodoItemDto {
  id: string;
  scope: TodoScope;
  ownerUserId: string;
  ownerName: string;
  assignedToUserId: string | null;
  assignedToName: string | null;
  title: string;
  description: string;
  status: TodoStatus;
  priority: TodoPriority;
  dueAtIso: string | null;
  completedAtIso: string | null;
  bucket: 'overdue' | 'upcoming' | 'completed' | 'no_date';
  sortOrder: number;
  noteCount: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface TodoAssigneeDto {
  userId: string;
  displayName: string;
  role: string;
}

export function normalizeTodoStatus(raw: unknown): TodoStatus | null {
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toLowerCase();
  return (TODO_STATUSES as readonly string[]).includes(norm) ? (norm as TodoStatus) : null;
}

export function normalizeTodoPriority(raw: unknown): TodoPriority | null {
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toLowerCase();
  return (TODO_PRIORITIES as readonly string[]).includes(norm) ? (norm as TodoPriority) : null;
}

export function normalizeTodoDueDate(raw: unknown): string | null | 'invalid' {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw !== 'string') return 'invalid';
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Support YYYY-MM-DD (treat as end-of-day UTC so due-date comparisons feel natural).
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = Date.parse(`${trimmed}T23:59:59.999Z`);
    if (!Number.isFinite(parsed)) return 'invalid';
    return new Date(parsed).toISOString();
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return 'invalid';
  return new Date(parsed).toISOString();
}

export function classifyTodoBucket(
  todo: {status: TodoStatus; dueAtIso: string | null},
  nowMs = Date.now(),
): 'overdue' | 'upcoming' | 'completed' | 'no_date' {
  if (todo.status === 'completed') return 'completed';
  if (!todo.dueAtIso) return 'no_date';
  const dueMs = Date.parse(todo.dueAtIso);
  if (!Number.isFinite(dueMs)) return 'no_date';
  return dueMs < nowMs ? 'overdue' : 'upcoming';
}
