import {useCallback, useEffect, useState} from 'react';
import {Calendar, CheckCircle2, Circle, Lock, Plus, Trash2} from 'lucide-react';
import {
  TODO_PRIORITIES,
  TODO_PRIORITY_LABELS,
  TODO_STATUS_LABELS,
  TODO_STATUSES,
  type TodoBucket,
  type TodoItemDto,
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

export function PersonalTodoPanel() {
  const [todos, setTodos] = useState<TodoItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [bucket, setBucket] = useState<TodoBucket>('all');
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TodoPriority>('medium');
  const [dueDate, setDueDate] = useState('');
  const [creating, setCreating] = useState(false);

  const loadTodos = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await mapleApiRequest<{todos: TodoItemDto[]}>('/api/v1/todos/personal');
      if (res.ok) {
        setTodos(res.data.todos);
      } else {
        setError(res.data.error ?? 'Could not load your tasks.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTodos();
  }, [loadTodos]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const res = await mapleApiRequest<{todo: TodoItemDto}>('/api/v1/todos/personal', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          priority,
          dueAt: dueDate || null,
        }),
      });
      if (!res.ok) {
        setError(res.data.error ?? 'Could not create task.');
        return;
      }
      setTitle('');
      setDescription('');
      setPriority('medium');
      setDueDate('');
      await loadTodos();
    } finally {
      setCreating(false);
    }
  };

  const handleToggleComplete = async (todo: TodoItemDto) => {
    setBusyId(todo.id);
    try {
      const nextStatus: TodoStatus = todo.status === 'completed' ? 'todo' : 'completed';
      const res = await mapleApiRequest<{todo: TodoItemDto}>(
        `/api/v1/todos/personal/${encodeURIComponent(todo.id)}`,
        {method: 'PATCH', body: JSON.stringify({status: nextStatus})},
      );
      if (res.ok) await loadTodos();
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusChange = async (todo: TodoItemDto, nextStatus: TodoStatus) => {
    setBusyId(todo.id);
    try {
      const res = await mapleApiRequest<{todo: TodoItemDto}>(
        `/api/v1/todos/personal/${encodeURIComponent(todo.id)}`,
        {method: 'PATCH', body: JSON.stringify({status: nextStatus})},
      );
      if (res.ok) await loadTodos();
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (todoId: string) => {
    setBusyId(todoId);
    try {
      const res = await mapleApiRequest(`/api/v1/todos/personal/${encodeURIComponent(todoId)}`, {
        method: 'DELETE',
      });
      if (res.ok) await loadTodos();
    } finally {
      setBusyId(null);
    }
  };

  const overdueCount = todos.filter((t) => t.bucket === 'overdue').length;
  const upcomingCount = todos.filter((t) => t.bucket === 'upcoming' || t.bucket === 'no_date').length;
  const completedCount = todos.filter((t) => t.status === 'completed').length;

  const visible = todos.filter((t) => {
    if (bucket === 'overdue') return t.bucket === 'overdue';
    if (bucket === 'upcoming') return t.bucket === 'upcoming' || t.bucket === 'no_date';
    if (bucket === 'completed') return t.status === 'completed';
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-5 sm:p-6 dark:border-white/[0.12] dark:bg-[#19191D]/90">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
              Personal To-Do List
            </h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
              <Lock className="h-3 w-3" aria-hidden="true" />
              <span>Private to your account — even administrators cannot view or modify these tasks.</span>
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleCreate(e)} className="mt-4 space-y-2.5">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              required
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Add a personal task..."
              aria-label="Task title"
              className="flex-1 rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
            />
            <select
              aria-label="Task priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as TodoPriority)}
              className="rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            >
              {TODO_PRIORITIES.map((p) => (
                <option key={p} value={p}>{TODO_PRIORITY_LABELS[p]}</option>
              ))}
            </select>
            <input
              type="date"
              aria-label="Due date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            />
            <button
              type="submit"
              disabled={creating || !title.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#c84902] disabled:opacity-50 dark:bg-[#C65A24]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add</span>
            </button>
          </div>
          <input
            type="text"
            maxLength={4000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional notes or details..."
            aria-label="Task description"
            className="w-full rounded-xl border border-slate-900/10 bg-slate-50/70 px-3 py-1.5 text-[11px] text-slate-800 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-white/12 dark:bg-[#141416] dark:text-[#D2CCC6]"
          />
        </form>

        {error && (
          <p className="mt-3 rounded-xl border border-red-500/30 bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        )}

        {/* Bucket Tabs */}
        <div className="mt-5 flex flex-wrap gap-1.5 border-b border-slate-900/8 pb-3 dark:border-white/10">
          {[
            {id: 'all' as const, label: `All (${todos.length})`},
            {id: 'overdue' as const, label: `Overdue (${overdueCount})`},
            {id: 'upcoming' as const, label: `Upcoming (${upcomingCount})`},
            {id: 'completed' as const, label: `Completed (${completedCount})`},
          ].map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setBucket(b.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                bucket === b.id
                  ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/8 dark:text-[#D2CCC6]'
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>

        {/* Task List */}
        {loading ? (
          <p className="py-8 text-center text-xs text-slate-500">Loading your tasks...</p>
        ) : visible.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500 dark:text-[#A5A09B]">
            No tasks in this view yet.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-900/8 dark:divide-white/10">
            {visible.map((todo) => {
              const done = todo.status === 'completed';
              return (
                <li key={todo.id} className="flex items-start gap-3 py-3">
                  <button
                    type="button"
                    disabled={busyId === todo.id}
                    aria-label={done ? `Mark ${todo.title} incomplete` : `Mark ${todo.title} complete`}
                    onClick={() => void handleToggleComplete(todo)}
                    className="mt-0.5 shrink-0 text-slate-400 hover:text-[#E25303] dark:text-[#A5A09B] dark:hover:text-orange-400"
                  >
                    {done ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-hidden="true" />
                    ) : (
                      <Circle className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className={`text-xs font-bold ${done ? 'line-through text-slate-400 dark:text-[#78716C]' : 'text-slate-950 dark:text-white'}`}>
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
                      <p className="mt-1 whitespace-pre-wrap text-[11px] text-slate-600 dark:text-[#A5A09B]">
                        {todo.description}
                      </p>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-slate-500 dark:text-[#A5A09B]">
                      {todo.dueAtIso && (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3 w-3" aria-hidden="true" />
                          Due {todo.dueAtIso.slice(0, 10)}
                        </span>
                      )}
                      <select
                        aria-label={`Status for ${todo.title}`}
                        value={todo.status}
                        disabled={busyId === todo.id}
                        onChange={(e) => void handleStatusChange(todo, e.target.value as TodoStatus)}
                        className="rounded-md border border-slate-900/10 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-700 dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]"
                      >
                        {TODO_STATUSES.map((s) => (
                          <option key={s} value={s}>{TODO_STATUS_LABELS[s]}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === todo.id}
                    aria-label={`Delete ${todo.title}`}
                    onClick={() => void handleDelete(todo.id)}
                    className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
