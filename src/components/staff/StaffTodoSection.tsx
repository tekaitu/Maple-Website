import {useCallback, useEffect, useState} from 'react';
import {
  Calendar,
  CheckCircle2,
  Circle,
  MessageSquare,
  Plus,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  TODO_PRIORITIES,
  TODO_PRIORITY_LABELS,
  TODO_STATUS_LABELS,
  TODO_STATUSES,
  type TodoAssigneeDto,
  type TodoBucket,
  type TodoItemDto,
  type TodoNoteDto,
  type TodoPriority,
  type TodoStatus,
} from '../../../shared/todos';
import {mapleApiRequest} from '../../context/PlatformContext';

function priorityClass(p: TodoPriority): string {
  switch (p) {
    case 'urgent':
      return 'border-red-500/35 bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300';
    case 'high':
      return 'border-orange-500/35 bg-orange-50 text-orange-700 dark:bg-orange-950/45 dark:text-orange-300';
    case 'medium':
      return 'border-amber-500/35 bg-amber-50 text-amber-700 dark:bg-amber-950/45 dark:text-amber-300';
    default:
      return 'border-slate-300 bg-slate-100 text-slate-600 dark:border-white/15 dark:bg-white/5 dark:text-[#A5A09B]';
  }
}

export function StaffTodoSection({
  actorRole,
  onFeedback,
}: {
  actorRole: string;
  onFeedback: (msg: {ok: boolean; text: string}) => void;
}) {
  const canManage = actorRole === 'admin' || actorRole === 'staff';
  const [todos, setTodos] = useState<TodoItemDto[]>([]);
  const [assignees, setAssignees] = useState<TodoAssigneeDto[]>([]);
  const [loading, setLoading] = useState(true);

  const [bucket, setBucket] = useState<TodoBucket>('all');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('');

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TodoPriority>('medium');
  const [dueDate, setDueDate] = useState('');
  const [assignedToUserId, setAssignedToUserId] = useState('');
  const [creating, setCreating] = useState(false);

  const [activeTodo, setActiveTodo] = useState<TodoItemDto | null>(null);
  const [notes, setNotes] = useState<TodoNoteDto[]>([]);
  const [noteInput, setNoteInput] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadTodos = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (priorityFilter) params.set('priority', priorityFilter);
      if (assigneeFilter) params.set('assignedToUserId', assigneeFilter);
      if (bucket !== 'all') params.set('bucket', bucket);
      const res = await mapleApiRequest<{todos: TodoItemDto[]; assignees: TodoAssigneeDto[]}>(
        `/api/v1/staff/todos?${params.toString()}`,
      );
      if (res.ok) {
        setTodos(res.data.todos);
        setAssignees(res.data.assignees);
      }
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, assigneeFilter, bucket]);

  useEffect(() => {
    void loadTodos();
  }, [loadTodos]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !canManage) return;
    setCreating(true);
    try {
      const res = await mapleApiRequest<{todo: TodoItemDto}>('/api/v1/staff/todos', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          priority,
          dueAt: dueDate || null,
          assignedToUserId: assignedToUserId || null,
        }),
      });
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not create team task.'});
        return;
      }
      setTitle('');
      setDescription('');
      setPriority('medium');
      setDueDate('');
      setAssignedToUserId('');
      onFeedback({ok: true, text: 'Team task created.'});
      await loadTodos();
    } finally {
      setCreating(false);
    }
  };

  const handleUpdate = async (
    todoId: string,
    patch: {status?: TodoStatus; assignedToUserId?: string | null; priority?: TodoPriority},
  ) => {
    setBusyId(todoId);
    try {
      const res = await mapleApiRequest<{todo: TodoItemDto}>(
        `/api/v1/staff/todos/${encodeURIComponent(todoId)}`,
        {method: 'PATCH', body: JSON.stringify(patch)},
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not update task.'});
        return;
      }
      await loadTodos();
      if (activeTodo?.id === todoId) setActiveTodo(res.data.todo);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (todoId: string) => {
    setBusyId(todoId);
    try {
      const res = await mapleApiRequest(`/api/v1/staff/todos/${encodeURIComponent(todoId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not delete task.'});
        return;
      }
      if (activeTodo?.id === todoId) setActiveTodo(null);
      await loadTodos();
    } finally {
      setBusyId(null);
    }
  };

  const openNotes = async (todo: TodoItemDto) => {
    setActiveTodo(todo);
    setNoteInput('');
    const res = await mapleApiRequest<{notes: TodoNoteDto[]}>(
      `/api/v1/staff/todos/${encodeURIComponent(todo.id)}/notes`,
    );
    if (res.ok) setNotes(res.data.notes);
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTodo || !noteInput.trim()) return;
    const res = await mapleApiRequest<{note: TodoNoteDto}>(
      `/api/v1/staff/todos/${encodeURIComponent(activeTodo.id)}/notes`,
      {method: 'POST', body: JSON.stringify({body: noteInput.trim()})},
    );
    if (!res.ok) {
      onFeedback({ok: false, text: res.data.error ?? 'Could not post note.'});
      return;
    }
    setNoteInput('');
    setNotes((prev) => [...prev, res.data.note]);
    await loadTodos();
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-lg font-extrabold text-slate-950 dark:text-white">
          Staff Tasks
        </h2>
        <p className="mt-0.5 text-xs text-slate-600 dark:text-[#A5A09B]">
          Coordinate team work, assign owners, track deadlines, and leave internal notes. Personal private tasks are never shown here.
        </p>
      </div>

      {canManage && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-2xl border border-slate-900/10 bg-white/95 p-4 space-y-2.5 dark:border-white/12 dark:bg-[#19191D]/90"
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <input
              type="text"
              required
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="New staff task title..."
              aria-label="Staff task title"
              className="rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs lg:col-span-2 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            />
            <select
              aria-label="Assign to staff member"
              value={assignedToUserId}
              onChange={(e) => setAssignedToUserId(e.target.value)}
              className="rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-white/15 dark:bg-[#141416] dark:text-white"
            >
              <option value="">Unassigned</option>
              {assignees.map((a) => (
                <option key={a.userId} value={a.userId}>{a.displayName} ({a.role})</option>
              ))}
            </select>
            <select
              aria-label="Staff task priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as TodoPriority)}
              className="rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-white/15 dark:bg-[#141416] dark:text-white"
            >
              {TODO_PRIORITIES.map((p) => (
                <option key={p} value={p}>{TODO_PRIORITY_LABELS[p]}</option>
              ))}
            </select>
            <input
              type="date"
              aria-label="Staff task due date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-white/15 dark:bg-[#141416] dark:text-white"
            />
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              maxLength={4000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Description or acceptance criteria..."
              aria-label="Staff task description"
              className="flex-1 rounded-xl border border-slate-900/10 bg-slate-50/70 px-3 py-1.5 text-xs dark:border-white/12 dark:bg-[#141416] dark:text-[#D2CCC6]"
            />
            <button
              type="submit"
              disabled={creating || !title.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#c84902] disabled:opacity-50 dark:bg-white dark:text-black"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Create Task</span>
            </button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'overdue', 'upcoming', 'completed'] as TodoBucket[]).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBucket(b)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize ${
                  bucket === b
                    ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/8 dark:text-[#D2CCC6]'
                }`}
              >
                {b}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {canManage && (
              <select
                aria-label="Filter by assignee"
                value={assigneeFilter}
                onChange={(e) => setAssigneeFilter(e.target.value)}
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1 text-[11px] dark:border-white/15 dark:bg-[#141416] dark:text-white"
              >
                <option value="">All assignees</option>
                <option value="unassigned">Unassigned</option>
                {assignees.map((a) => (
                  <option key={a.userId} value={a.userId}>{a.displayName}</option>
                ))}
              </select>
            )}
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1 text-[11px] dark:border-white/15 dark:bg-[#141416] dark:text-white"
            >
              <option value="">All statuses</option>
              {TODO_STATUSES.map((s) => (
                <option key={s} value={s}>{TODO_STATUS_LABELS[s]}</option>
              ))}
            </select>
            <select
              aria-label="Filter by priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1 text-[11px] dark:border-white/15 dark:bg-[#141416] dark:text-white"
            >
              <option value="">All priorities</option>
              {TODO_PRIORITIES.map((p) => (
                <option key={p} value={p}>{TODO_PRIORITY_LABELS[p]}</option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <p className="py-8 text-center text-xs text-slate-500">Loading staff tasks...</p>
        ) : todos.length === 0 ? (
          <div className="py-8 text-center">
            <Users className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" />
            <p className="mt-2 text-xs text-slate-500 dark:text-[#A5A09B]">
              No staff tasks match the current filters.
            </p>
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-slate-900/8 dark:divide-white/10">
            {todos.map((todo) => {
              const done = todo.status === 'completed';
              return (
                <li key={todo.id} className="flex flex-wrap items-start gap-3 py-3">
                  <button
                    type="button"
                    disabled={busyId === todo.id}
                    aria-label={done ? `Reopen ${todo.title}` : `Complete ${todo.title}`}
                    onClick={() => void handleUpdate(todo.id, {status: done ? 'todo' : 'completed'})}
                    className="mt-0.5 shrink-0 text-slate-400 hover:text-[#E25303]"
                  >
                    {done ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-hidden="true" />
                    ) : (
                      <Circle className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className={`text-xs font-bold ${done ? 'line-through text-slate-400' : 'text-slate-950 dark:text-white'}`}>
                        {todo.title}
                      </p>
                      <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase ${priorityClass(todo.priority)}`}>
                        {TODO_PRIORITY_LABELS[todo.priority]}
                      </span>
                      {todo.bucket === 'overdue' && (
                        <span className="rounded-md border border-red-500/35 bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-700 dark:bg-red-950/50 dark:text-red-300">
                          Overdue
                        </span>
                      )}
                    </div>
                    {todo.description && (
                      <p className="mt-0.5 text-[11px] text-slate-600 dark:text-[#A5A09B]">
                        {todo.description}
                      </p>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-slate-500 dark:text-[#A5A09B]">
                      <span>By {todo.ownerName}</span>
                      {todo.dueAtIso && (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3 w-3" aria-hidden="true" />
                          {todo.dueAtIso.slice(0, 10)}
                        </span>
                      )}
                      {canManage ? (
                        <select
                          aria-label={`Assignee for ${todo.title}`}
                          value={todo.assignedToUserId ?? ''}
                          onChange={(e) =>
                            void handleUpdate(todo.id, {assignedToUserId: e.target.value || null})
                          }
                          className="rounded-md border border-slate-900/10 bg-slate-50 px-1.5 py-0.5 text-[10px] dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]"
                        >
                          <option value="">Unassigned</option>
                          {assignees.map((a) => (
                            <option key={a.userId} value={a.userId}>{a.displayName}</option>
                          ))}
                        </select>
                      ) : (
                        <span>Assigned: {todo.assignedToName ?? 'Unassigned'}</span>
                      )}
                      <select
                        aria-label={`Status for ${todo.title}`}
                        value={todo.status}
                        onChange={(e) => void handleUpdate(todo.id, {status: e.target.value as TodoStatus})}
                        className="rounded-md border border-slate-900/10 bg-slate-50 px-1.5 py-0.5 text-[10px] dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]"
                      >
                        {TODO_STATUSES.map((s) => (
                          <option key={s} value={s}>{TODO_STATUS_LABELS[s]}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void openNotes(todo)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-900/10 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/12 dark:bg-[#141416] dark:text-[#D2CCC6]"
                    >
                      <MessageSquare className="h-3 w-3" aria-hidden="true" />
                      <span>{todo.noteCount}</span>
                    </button>
                    {canManage && (
                      <button
                        type="button"
                        aria-label={`Delete ${todo.title}`}
                        onClick={() => void handleDelete(todo.id)}
                        className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Internal Notes Modal */}
      {activeTodo && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveTodo(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="staff-todo-notes-title"
            className="w-full max-w-lg rounded-2xl border border-slate-900/12 bg-white p-5 shadow-2xl dark:border-white/15 dark:bg-[#19191D]"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 id="staff-todo-notes-title" className="font-display text-sm font-extrabold text-slate-950 dark:text-white">
                  {activeTodo.title}
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                  Internal team notes ({notes.length})
                </p>
              </div>
              <button
                type="button"
                aria-label="Close notes dialog"
                onClick={() => setActiveTodo(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-[#202024]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-3 max-h-60 space-y-2 overflow-y-auto">
              {notes.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-500">No internal notes yet.</p>
              ) : (
                notes.map((n) => (
                  <div key={n.id} className="rounded-xl border border-slate-900/8 bg-slate-50 p-2.5 text-xs dark:border-white/10 dark:bg-[#141416]">
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span className="font-bold text-slate-800 dark:text-white">{n.authorName}</span>
                      <span>{new Date(n.createdAtIso).toLocaleString()}</span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-slate-700 dark:text-[#D2CCC6]">{n.body}</p>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={(e) => void handleAddNote(e)} className="mt-3 flex gap-2">
              <input
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Add an internal update..."
                className="flex-1 rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
              <button
                type="submit"
                disabled={!noteInput.trim()}
                className="inline-flex items-center gap-1 rounded-xl bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-black"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Send</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
