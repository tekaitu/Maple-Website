import crypto from 'node:crypto';
import {
  classifyTodoBucket,
  normalizeTodoDueDate,
  normalizeTodoPriority,
  normalizeTodoStatus,
  type TodoAssigneeDto,
  type TodoBucket,
  type TodoItemDto,
  type TodoNoteDto,
  type TodoPriority,
  type TodoStatus,
} from '../../shared/todos.ts';
import type {MapleDatabase, SqlParam} from '../db/client.ts';
import type {MapleUserRole} from './accountRepo.ts';

interface TodoRow extends Record<string, unknown> {
  id: string;
  scope: 'personal' | 'staff';
  owner_user_id: string;
  owner_name: string | null;
  assigned_to_user_id: string | null;
  assigned_to_name: string | null;
  title: string;
  description: string;
  status: string;
  priority: string;
  due_at: string | null;
  completed_at: string | null;
  sort_order: number | string;
  note_count: number | string;
  created_at: string;
  updated_at: string;
}

const TODO_SELECT_SQL = `
  SELECT
    t.id, t.scope, t.owner_user_id,
    COALESCE(lm_owner.current_username, u_owner.handle, 'User') AS owner_name,
    t.assigned_to_user_id,
    CASE WHEN t.assigned_to_user_id IS NULL THEN NULL ELSE COALESCE(lm_assign.current_username, u_assign.handle, 'Staff') END AS assigned_to_name,
    t.title, t.description, t.status, t.priority,
    t.due_at, t.completed_at, t.sort_order,
    (SELECT COUNT(*) FROM maple_todo_notes n WHERE n.todo_id = t.id) AS note_count,
    t.created_at, t.updated_at
  FROM maple_todos t
  LEFT JOIN maple_users u_owner ON u_owner.id = t.owner_user_id
  LEFT JOIN linked_minecraft_identities lm_owner ON lm_owner.user_id = t.owner_user_id
  LEFT JOIN maple_users u_assign ON u_assign.id = t.assigned_to_user_id
  LEFT JOIN linked_minecraft_identities lm_assign ON lm_assign.user_id = t.assigned_to_user_id
`;

function mapTodoRow(row: TodoRow, nowMs = Date.now()): TodoItemDto {
  const status = (normalizeTodoStatus(row.status) ?? 'todo') as TodoStatus;
  const priority = (normalizeTodoPriority(row.priority) ?? 'medium') as TodoPriority;
  return {
    id: row.id,
    scope: row.scope,
    ownerUserId: row.owner_user_id,
    ownerName: row.owner_name || 'User',
    assignedToUserId: row.assigned_to_user_id ?? null,
    assignedToName: row.assigned_to_name ?? null,
    title: row.title,
    description: row.description ?? '',
    status,
    priority,
    dueAtIso: row.due_at ?? null,
    completedAtIso: row.completed_at ?? null,
    bucket: classifyTodoBucket({status, dueAtIso: row.due_at ?? null}, nowMs),
    sortOrder: Number(row.sort_order ?? 0),
    noteCount: Number(row.note_count ?? 0),
    createdAtIso: row.created_at,
    updatedAtIso: row.updated_at,
  };
}

function validateTitleAndDescription(
  rawTitle: unknown,
  rawDescription: unknown,
  requireTitle: boolean,
): {ok: true; title?: string; description?: string} | {ok: false; error: string} {
  let title: string | undefined;
  if (rawTitle !== undefined) {
    if (typeof rawTitle !== 'string') return {ok: false, error: 'Task title must be text.'};
    const trimmed = rawTitle.trim();
    if (trimmed.length < 1 || trimmed.length > 160) {
      return {ok: false, error: 'Task title must be between 1 and 160 characters.'};
    }
    title = trimmed;
  } else if (requireTitle) {
    return {ok: false, error: 'Task title is required.'};
  }

  let description: string | undefined;
  if (rawDescription !== undefined) {
    if (typeof rawDescription !== 'string') return {ok: false, error: 'Task description must be text.'};
    const trimmed = rawDescription.trim();
    if (trimmed.length > 4000) {
      return {ok: false, error: 'Task description cannot exceed 4,000 characters.'};
    }
    description = trimmed;
  }
  return {ok: true, title, description};
}

function filterByBucket(items: TodoItemDto[], bucket?: TodoBucket): TodoItemDto[] {
  if (!bucket || bucket === 'all') return items;
  if (bucket === 'completed') return items.filter((t) => t.status === 'completed');
  if (bucket === 'overdue') return items.filter((t) => t.bucket === 'overdue');
  if (bucket === 'upcoming') return items.filter((t) => t.bucket === 'upcoming' || t.bucket === 'no_date');
  return items;
}

const PRIORITY_SORT_SQL = `CASE t.priority WHEN 'urgent' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END`;

// ── Personal Private To-Do (strict owner isolation; even admins receive 404 for others' tasks) ──

export async function listPersonalTodos(
  db: MapleDatabase,
  ownerUserId: string,
  filters: {status?: string; priority?: string; bucket?: TodoBucket; q?: string} = {},
): Promise<TodoItemDto[]> {
  const where: string[] = [`t.scope = 'personal'`, `t.owner_user_id = $1`];
  const params: SqlParam[] = [ownerUserId];
  let idx = 2;

  const st = normalizeTodoStatus(filters.status);
  if (st) {
    where.push(`t.status = $${idx++}`);
    params.push(st);
  }
  const pr = normalizeTodoPriority(filters.priority);
  if (pr) {
    where.push(`t.priority = $${idx++}`);
    params.push(pr);
  }
  if (filters.q && filters.q.trim()) {
    const like = `%${filters.q.trim().toLowerCase()}%`;
    where.push(`(LOWER(t.title) LIKE $${idx} OR LOWER(t.description) LIKE $${idx})`);
    params.push(like);
    idx += 1;
  }

  const rows = await db.queryAll<TodoRow>(
    `${TODO_SELECT_SQL} WHERE ${where.join(' AND ')}
     ORDER BY (CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END) ASC,
              CASE WHEN t.due_at IS NULL THEN 1 ELSE 0 END ASC,
              t.due_at ASC,
              ${PRIORITY_SORT_SQL} DESC,
              t.created_at DESC`,
    params,
  );
  const mapped = rows.map((r) => mapTodoRow(r));
  return filterByBucket(mapped, filters.bucket);
}

export async function createPersonalTodo(
  db: MapleDatabase,
  ownerUserId: string,
  input: {
    title: unknown;
    description?: unknown;
    priority?: unknown;
    status?: unknown;
    dueAt?: unknown;
  },
): Promise<{ok: true; todo: TodoItemDto} | {ok: false; status: number; error: string}> {
  const td = validateTitleAndDescription(input.title, input.description ?? '', true);
  if (!td.ok) return {ok: false, status: 400, error: td.error};

  const priority = input.priority !== undefined ? normalizeTodoPriority(input.priority) : 'medium';
  if (!priority) return {ok: false, status: 400, error: 'Invalid task priority.'};

  const status = input.status !== undefined ? normalizeTodoStatus(input.status) : 'todo';
  if (!status) return {ok: false, status: 400, error: 'Invalid task status.'};

  const dueAt = normalizeTodoDueDate(input.dueAt);
  if (dueAt === 'invalid') return {ok: false, status: 400, error: 'Invalid due date.'};

  const id = `todo_${crypto.randomUUID().replace(/-/g, '')}`;
  const nowIso = new Date().toISOString();
  const completedAt = status === 'completed' ? nowIso : null;

  await db.execute(
    `INSERT INTO maple_todos (
       id, scope, owner_user_id, assigned_to_user_id, title, description,
       status, priority, due_at, completed_at, sort_order, created_at, updated_at
     ) VALUES ($1, 'personal', $2, NULL, $3, $4, $5, $6, $7, $8, 0, $9, $9)`,
    [id, ownerUserId, td.title!, td.description ?? '', status, priority, dueAt, completedAt, nowIso],
  );

  const created = await db.queryOne<TodoRow>(
    `${TODO_SELECT_SQL} WHERE t.id = $1 AND t.scope = 'personal' AND t.owner_user_id = $2`,
    [id, ownerUserId],
  );
  return {ok: true, todo: mapTodoRow(created!)};
}

export async function updatePersonalTodo(
  db: MapleDatabase,
  ownerUserId: string,
  todoId: string,
  patch: {
    title?: unknown;
    description?: unknown;
    priority?: unknown;
    status?: unknown;
    dueAt?: unknown;
  },
): Promise<{ok: true; todo: TodoItemDto} | {ok: false; status: number; error: string}> {
  const existing = await db.queryOne<{
    id: string;
    title: string;
    description: string;
    status: string;
    priority: string;
    due_at: string | null;
    completed_at: string | null;
  }>(
    `SELECT id, title, description, status, priority, due_at, completed_at
     FROM maple_todos
     WHERE id = $1 AND scope = 'personal' AND owner_user_id = $2`,
    [todoId, ownerUserId],
  );
  // Always return 404 to prevent leaking existence of other users' private tasks.
  if (!existing) return {ok: false, status: 404, error: 'Task not found.'};

  const td = validateTitleAndDescription(patch.title, patch.description, false);
  if (!td.ok) return {ok: false, status: 400, error: td.error};

  let nextPriority = existing.priority as TodoPriority;
  if (patch.priority !== undefined) {
    const p = normalizeTodoPriority(patch.priority);
    if (!p) return {ok: false, status: 400, error: 'Invalid task priority.'};
    nextPriority = p;
  }

  let nextStatus = existing.status as TodoStatus;
  if (patch.status !== undefined) {
    const s = normalizeTodoStatus(patch.status);
    if (!s) return {ok: false, status: 400, error: 'Invalid task status.'};
    nextStatus = s;
  }

  let nextDueAt = existing.due_at;
  if (patch.dueAt !== undefined) {
    const d = normalizeTodoDueDate(patch.dueAt);
    if (d === 'invalid') return {ok: false, status: 400, error: 'Invalid due date.'};
    nextDueAt = d;
  }

  const nowIso = new Date().toISOString();
  const nextCompletedAt =
    nextStatus === 'completed'
      ? existing.completed_at ?? nowIso
      : null;

  await db.execute(
    `UPDATE maple_todos
     SET title = $1, description = $2, status = $3, priority = $4,
         due_at = $5, completed_at = $6, updated_at = $7
     WHERE id = $8 AND scope = 'personal' AND owner_user_id = $9`,
    [
      td.title ?? existing.title,
      td.description ?? existing.description,
      nextStatus,
      nextPriority,
      nextDueAt,
      nextCompletedAt,
      nowIso,
      todoId,
      ownerUserId,
    ],
  );

  const updated = await db.queryOne<TodoRow>(
    `${TODO_SELECT_SQL} WHERE t.id = $1 AND t.scope = 'personal' AND t.owner_user_id = $2`,
    [todoId, ownerUserId],
  );
  return {ok: true, todo: mapTodoRow(updated!)};
}

export async function deletePersonalTodo(
  db: MapleDatabase,
  ownerUserId: string,
  todoId: string,
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  const res = await db.execute(
    `DELETE FROM maple_todos WHERE id = $1 AND scope = 'personal' AND owner_user_id = $2`,
    [todoId, ownerUserId],
  );
  if (res.rowCount === 0) return {ok: false, status: 404, error: 'Task not found.'};
  return {ok: true};
}

// ── Staff Shared Team To-Do (strict staff RBAC; never exposes personal tasks) ──

function canManageAllStaffTodos(role: MapleUserRole): boolean {
  return role === 'admin' || role === 'staff';
}

export async function listAssignableStaff(db: MapleDatabase): Promise<TodoAssigneeDto[]> {
  const rows = await db.queryAll<{
    id: string;
    display_name: string;
    role: string;
  }>(
    `SELECT u.id, COALESCE(lm.current_username, u.handle) AS display_name, u.role
     FROM maple_users u
     LEFT JOIN linked_minecraft_identities lm ON lm.user_id = u.id
     WHERE u.role IN ('admin', 'staff', 'moderator')
     ORDER BY CASE u.role WHEN 'admin' THEN 3 WHEN 'staff' THEN 2 ELSE 1 END DESC,
              LOWER(COALESCE(lm.current_username, u.handle)) ASC`,
  );
  return rows.map((r) => ({userId: r.id, displayName: r.display_name, role: r.role}));
}

export async function listStaffTodos(
  db: MapleDatabase,
  actor: {userId: string; role: MapleUserRole},
  filters: {
    status?: string;
    priority?: string;
    assignedToUserId?: string;
    bucket?: TodoBucket;
    q?: string;
  } = {},
): Promise<TodoItemDto[]> {
  const where: string[] = [`t.scope = 'staff'`];
  const params: SqlParam[] = [];
  let idx = 1;

  // Moderators see staff tasks assigned to them or created by them; admins & staff see all team tasks.
  if (!canManageAllStaffTodos(actor.role)) {
    where.push(`(t.assigned_to_user_id = $${idx} OR t.owner_user_id = $${idx})`);
    params.push(actor.userId);
    idx += 1;
  } else if (filters.assignedToUserId === 'unassigned') {
    where.push(`t.assigned_to_user_id IS NULL`);
  } else if (filters.assignedToUserId && filters.assignedToUserId.trim()) {
    where.push(`t.assigned_to_user_id = $${idx++}`);
    params.push(filters.assignedToUserId.trim());
  }

  const st = normalizeTodoStatus(filters.status);
  if (st) {
    where.push(`t.status = $${idx++}`);
    params.push(st);
  }
  const pr = normalizeTodoPriority(filters.priority);
  if (pr) {
    where.push(`t.priority = $${idx++}`);
    params.push(pr);
  }
  if (filters.q && filters.q.trim()) {
    const like = `%${filters.q.trim().toLowerCase()}%`;
    where.push(`(LOWER(t.title) LIKE $${idx} OR LOWER(t.description) LIKE $${idx})`);
    params.push(like);
    idx += 1;
  }

  const rows = await db.queryAll<TodoRow>(
    `${TODO_SELECT_SQL} WHERE ${where.join(' AND ')}
     ORDER BY (CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END) ASC,
              CASE WHEN t.due_at IS NULL THEN 1 ELSE 0 END ASC,
              t.due_at ASC,
              ${PRIORITY_SORT_SQL} DESC,
              t.created_at DESC`,
    params,
  );
  return filterByBucket(rows.map((r) => mapTodoRow(r)), filters.bucket);
}

export async function createStaffTodo(
  db: MapleDatabase,
  actor: {userId: string; role: MapleUserRole},
  input: {
    title: unknown;
    description?: unknown;
    priority?: unknown;
    status?: unknown;
    dueAt?: unknown;
    assignedToUserId?: unknown;
  },
): Promise<{ok: true; todo: TodoItemDto} | {ok: false; status: number; error: string}> {
  if (!canManageAllStaffTodos(actor.role)) {
    return {ok: false, status: 403, error: 'Only administrators and staff managers can create team tasks.'};
  }
  const td = validateTitleAndDescription(input.title, input.description ?? '', true);
  if (!td.ok) return {ok: false, status: 400, error: td.error};

  const priority = input.priority !== undefined ? normalizeTodoPriority(input.priority) : 'medium';
  if (!priority) return {ok: false, status: 400, error: 'Invalid task priority.'};

  const status = input.status !== undefined ? normalizeTodoStatus(input.status) : 'todo';
  if (!status) return {ok: false, status: 400, error: 'Invalid task status.'};

  const dueAt = normalizeTodoDueDate(input.dueAt);
  if (dueAt === 'invalid') return {ok: false, status: 400, error: 'Invalid due date.'};

  let assignedToUserId: string | null = null;
  if (typeof input.assignedToUserId === 'string' && input.assignedToUserId.trim()) {
    const target = await db.queryOne<{id: string; role: string}>(
      `SELECT id, role FROM maple_users WHERE id = $1`,
      [input.assignedToUserId.trim()],
    );
    if (!target || !['admin', 'staff', 'moderator'].includes(target.role)) {
      return {ok: false, status: 400, error: 'Selected assignee must be a staff member.'};
    }
    assignedToUserId = target.id;
  }

  const id = `todo_${crypto.randomUUID().replace(/-/g, '')}`;
  const nowIso = new Date().toISOString();
  const completedAt = status === 'completed' ? nowIso : null;

  await db.execute(
    `INSERT INTO maple_todos (
       id, scope, owner_user_id, assigned_to_user_id, title, description,
       status, priority, due_at, completed_at, sort_order, created_at, updated_at
     ) VALUES ($1, 'staff', $2, $3, $4, $5, $6, $7, $8, $9, 0, $10, $10)`,
    [
      id,
      actor.userId,
      assignedToUserId,
      td.title!,
      td.description ?? '',
      status,
      priority,
      dueAt,
      completedAt,
      nowIso,
    ],
  );

  const created = await db.queryOne<TodoRow>(
    `${TODO_SELECT_SQL} WHERE t.id = $1 AND t.scope = 'staff'`,
    [id],
  );
  return {ok: true, todo: mapTodoRow(created!)};
}

export async function updateStaffTodo(
  db: MapleDatabase,
  actor: {userId: string; role: MapleUserRole},
  todoId: string,
  patch: {
    title?: unknown;
    description?: unknown;
    priority?: unknown;
    status?: unknown;
    dueAt?: unknown;
    assignedToUserId?: unknown;
  },
): Promise<{ok: true; todo: TodoItemDto} | {ok: false; status: number; error: string}> {
  const existing = await db.queryOne<{
    id: string;
    owner_user_id: string;
    assigned_to_user_id: string | null;
    title: string;
    description: string;
    status: string;
    priority: string;
    due_at: string | null;
    completed_at: string | null;
  }>(
    `SELECT id, owner_user_id, assigned_to_user_id, title, description, status, priority, due_at, completed_at
     FROM maple_todos
     WHERE id = $1 AND scope = 'staff'`,
    [todoId],
  );
  if (!existing) return {ok: false, status: 404, error: 'Staff task not found.'};

  const isManager = canManageAllStaffTodos(actor.role);
  const isAssignee = existing.assigned_to_user_id === actor.userId;
  if (!isManager && !isAssignee) {
    return {ok: false, status: 403, error: 'You can only update staff tasks assigned to you.'};
  }
  if (
    !isManager &&
    (patch.assignedToUserId !== undefined ||
      patch.title !== undefined ||
      patch.description !== undefined ||
      patch.priority !== undefined ||
      patch.dueAt !== undefined)
  ) {
    return {
      ok: false,
      status: 403,
      error: 'Moderators can update status and add notes on assigned tasks, but only staff managers can edit assignment or scope.',
    };
  }

  const td = validateTitleAndDescription(patch.title, patch.description, false);
  if (!td.ok) return {ok: false, status: 400, error: td.error};

  let nextPriority = existing.priority as TodoPriority;
  if (patch.priority !== undefined) {
    const p = normalizeTodoPriority(patch.priority);
    if (!p) return {ok: false, status: 400, error: 'Invalid task priority.'};
    nextPriority = p;
  }

  let nextStatus = existing.status as TodoStatus;
  if (patch.status !== undefined) {
    const s = normalizeTodoStatus(patch.status);
    if (!s) return {ok: false, status: 400, error: 'Invalid task status.'};
    nextStatus = s;
  }

  let nextDueAt = existing.due_at;
  if (patch.dueAt !== undefined) {
    const d = normalizeTodoDueDate(patch.dueAt);
    if (d === 'invalid') return {ok: false, status: 400, error: 'Invalid due date.'};
    nextDueAt = d;
  }

  let nextAssigned = existing.assigned_to_user_id;
  if (patch.assignedToUserId !== undefined) {
    if (patch.assignedToUserId === null || patch.assignedToUserId === '') {
      nextAssigned = null;
    } else if (typeof patch.assignedToUserId === 'string') {
      const target = await db.queryOne<{id: string; role: string}>(
        `SELECT id, role FROM maple_users WHERE id = $1`,
        [patch.assignedToUserId.trim()],
      );
      if (!target || !['admin', 'staff', 'moderator'].includes(target.role)) {
        return {ok: false, status: 400, error: 'Selected assignee must be a staff member.'};
      }
      nextAssigned = target.id;
    } else {
      return {ok: false, status: 400, error: 'Invalid assignee.'};
    }
  }

  const nowIso = new Date().toISOString();
  const nextCompletedAt =
    nextStatus === 'completed' ? existing.completed_at ?? nowIso : null;

  await db.execute(
    `UPDATE maple_todos
     SET title = $1, description = $2, status = $3, priority = $4,
         due_at = $5, completed_at = $6, assigned_to_user_id = $7, updated_at = $8
     WHERE id = $9 AND scope = 'staff'`,
    [
      td.title ?? existing.title,
      td.description ?? existing.description,
      nextStatus,
      nextPriority,
      nextDueAt,
      nextCompletedAt,
      nextAssigned,
      nowIso,
      todoId,
    ],
  );

  const updated = await db.queryOne<TodoRow>(
    `${TODO_SELECT_SQL} WHERE t.id = $1 AND t.scope = 'staff'`,
    [todoId],
  );
  return {ok: true, todo: mapTodoRow(updated!)};
}

export async function deleteStaffTodo(
  db: MapleDatabase,
  actor: {userId: string; role: MapleUserRole},
  todoId: string,
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  if (!canManageAllStaffTodos(actor.role)) {
    return {ok: false, status: 403, error: 'Only administrators and staff managers can delete team tasks.'};
  }
  const res = await db.execute(
    `DELETE FROM maple_todos WHERE id = $1 AND scope = 'staff'`,
    [todoId],
  );
  if (res.rowCount === 0) return {ok: false, status: 404, error: 'Staff task not found.'};
  return {ok: true};
}

export async function listStaffTodoNotes(
  db: MapleDatabase,
  actor: {userId: string; role: MapleUserRole},
  todoId: string,
): Promise<{ok: true; notes: TodoNoteDto[]} | {ok: false; status: number; error: string}> {
  const existing = await db.queryOne<{owner_user_id: string; assigned_to_user_id: string | null}>(
    `SELECT owner_user_id, assigned_to_user_id FROM maple_todos WHERE id = $1 AND scope = 'staff'`,
    [todoId],
  );
  if (!existing) return {ok: false, status: 404, error: 'Staff task not found.'};
  if (
    !canManageAllStaffTodos(actor.role) &&
    existing.assigned_to_user_id !== actor.userId &&
    existing.owner_user_id !== actor.userId
  ) {
    return {ok: false, status: 403, error: 'Not authorized to view notes on this task.'};
  }
  const rows = await db.queryAll<{
    id: string;
    todo_id: string;
    author_user_id: string;
    author_handle: string;
    body: string;
    created_at: string;
  }>(
    `SELECT * FROM maple_todo_notes WHERE todo_id = $1 ORDER BY created_at ASC`,
    [todoId],
  );
  return {
    ok: true,
    notes: rows.map((n) => ({
      id: n.id,
      todoId: n.todo_id,
      authorUserId: n.author_user_id,
      authorName: n.author_handle,
      body: n.body,
      createdAtIso: n.created_at,
    })),
  };
}

export async function addStaffTodoNote(
  db: MapleDatabase,
  actor: {userId: string; handle: string; role: MapleUserRole},
  todoId: string,
  body: string,
): Promise<{ok: true; note: TodoNoteDto} | {ok: false; status: number; error: string}> {
  const trimmed = body.trim();
  if (!trimmed || trimmed.length > 2000) {
    return {ok: false, status: 400, error: 'Note must be between 1 and 2,000 characters.'};
  }
  const existing = await db.queryOne<{owner_user_id: string; assigned_to_user_id: string | null}>(
    `SELECT owner_user_id, assigned_to_user_id FROM maple_todos WHERE id = $1 AND scope = 'staff'`,
    [todoId],
  );
  if (!existing) return {ok: false, status: 404, error: 'Staff task not found.'};
  if (
    !canManageAllStaffTodos(actor.role) &&
    existing.assigned_to_user_id !== actor.userId &&
    existing.owner_user_id !== actor.userId
  ) {
    return {ok: false, status: 403, error: 'Not authorized to comment on this task.'};
  }
  const id = `tnote_${crypto.randomUUID().replace(/-/g, '')}`;
  const nowIso = new Date().toISOString();
  await db.execute(
    `INSERT INTO maple_todo_notes (id, todo_id, author_user_id, author_handle, body, created_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, todoId, actor.userId, actor.handle, trimmed, nowIso],
  );
  return {
    ok: true,
    note: {
      id,
      todoId,
      authorUserId: actor.userId,
      authorName: actor.handle,
      body: trimmed,
      createdAtIso: nowIso,
    },
  };
}
