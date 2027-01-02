import type {Express, NextFunction, Request, Response} from 'express';
import {TODO_BUCKETS, type TodoBucket} from '../../shared/todos.ts';
import type {MapleDatabase} from '../db/client.ts';
import {isStaffRole} from '../services/accountRepo.ts';
import {
  addStaffTodoNote,
  createPersonalTodo,
  createStaffTodo,
  deletePersonalTodo,
  deleteStaffTodo,
  listAssignableStaff,
  listPersonalTodos,
  listStaffTodoNotes,
  listStaffTodos,
  updatePersonalTodo,
  updateStaffTodo,
} from '../services/todosRepo.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';

function paramStr(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

function parseBucket(raw: unknown): TodoBucket {
  if (typeof raw === 'string' && (TODO_BUCKETS as readonly string[]).includes(raw)) {
    return raw as TodoBucket;
  }
  return 'all';
}

function requireStaffMember(req: AuthedRequest, res: Response, next: NextFunction): void {
  const role = req.mapleSession?.account.role;
  if (!role || !isStaffRole(role)) {
    res.status(403).json({error: 'Staff access is required for team tasks.'});
    return;
  }
  next();
}

export function registerTodosRoutes(
  app: Express,
  deps: {
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
  },
): void {
  const {db, csrfMiddleware} = deps;
  const requireSession = createRequireSessionMiddleware(db);

  // ── Personal Private To-Do Routes ──

  app.get('/api/v1/todos/personal', requireSession, async (req: AuthedRequest, res: Response) => {
    try {
      const todos = await listPersonalTodos(db, req.mapleSession!.userId, {
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        priority: typeof req.query.priority === 'string' ? req.query.priority : undefined,
        bucket: parseBucket(req.query.bucket),
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
      });
      res.json({todos});
    } catch (err) {
      console.error('Personal todos list error:', err);
      res.status(500).json({error: 'Unable to load your personal tasks.'});
    }
  });

  app.post(
    '/api/v1/todos/personal',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          title?: unknown;
          description?: unknown;
          priority?: unknown;
          status?: unknown;
          dueAt?: unknown;
        };
        const result = await createPersonalTodo(db, req.mapleSession!.userId, {
          ...body,
          title: body.title,
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({todo: result.todo});
      } catch (err) {
        console.error('Personal todo create error:', err);
        res.status(500).json({error: 'Unable to create task.'});
      }
    },
  );

  app.patch(
    '/api/v1/todos/personal/:id',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          title?: unknown;
          description?: unknown;
          priority?: unknown;
          status?: unknown;
          dueAt?: unknown;
        };
        const result = await updatePersonalTodo(
          db,
          req.mapleSession!.userId,
          paramStr(req.params.id),
          body,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({todo: result.todo});
      } catch (err) {
        console.error('Personal todo update error:', err);
        res.status(500).json({error: 'Unable to update task.'});
      }
    },
  );

  app.delete(
    '/api/v1/todos/personal/:id',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const result = await deletePersonalTodo(
          db,
          req.mapleSession!.userId,
          paramStr(req.params.id),
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({ok: true});
      } catch (err) {
        console.error('Personal todo delete error:', err);
        res.status(500).json({error: 'Unable to delete task.'});
      }
    },
  );

  // ── Staff Team To-Do Routes ──

  app.get(
    '/api/v1/staff/todos',
    requireSession,
    requireStaffMember,
    async (req: AuthedRequest, res: Response) => {
      try {
        const actor = {
          userId: req.mapleSession!.userId,
          role: req.mapleSession!.account.role,
        };
        const [todos, assignees] = await Promise.all([
          listStaffTodos(db, actor, {
            status: typeof req.query.status === 'string' ? req.query.status : undefined,
            priority: typeof req.query.priority === 'string' ? req.query.priority : undefined,
            assignedToUserId:
              typeof req.query.assignedToUserId === 'string' ? req.query.assignedToUserId : undefined,
            bucket: parseBucket(req.query.bucket),
            q: typeof req.query.q === 'string' ? req.query.q : undefined,
          }),
          listAssignableStaff(db),
        ]);
        res.json({todos, assignees});
      } catch (err) {
        console.error('Staff todos list error:', err);
        res.status(500).json({error: 'Unable to load staff tasks.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/todos',
    csrfMiddleware,
    requireSession,
    requireStaffMember,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          title?: unknown;
          description?: unknown;
          priority?: unknown;
          status?: unknown;
          dueAt?: unknown;
          assignedToUserId?: unknown;
        };
        const result = await createStaffTodo(
          db,
          {userId: req.mapleSession!.userId, role: req.mapleSession!.account.role},
          {...body, title: body.title},
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({todo: result.todo});
      } catch (err) {
        console.error('Staff todo create error:', err);
        res.status(500).json({error: 'Unable to create staff task.'});
      }
    },
  );

  app.patch(
    '/api/v1/staff/todos/:id',
    csrfMiddleware,
    requireSession,
    requireStaffMember,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {
          title?: unknown;
          description?: unknown;
          priority?: unknown;
          status?: unknown;
          dueAt?: unknown;
          assignedToUserId?: unknown;
        };
        const result = await updateStaffTodo(
          db,
          {userId: req.mapleSession!.userId, role: req.mapleSession!.account.role},
          paramStr(req.params.id),
          body,
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({todo: result.todo});
      } catch (err) {
        console.error('Staff todo update error:', err);
        res.status(500).json({error: 'Unable to update staff task.'});
      }
    },
  );

  app.delete(
    '/api/v1/staff/todos/:id',
    csrfMiddleware,
    requireSession,
    requireStaffMember,
    async (req: AuthedRequest, res: Response) => {
      try {
        const result = await deleteStaffTodo(
          db,
          {userId: req.mapleSession!.userId, role: req.mapleSession!.account.role},
          paramStr(req.params.id),
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({ok: true});
      } catch (err) {
        console.error('Staff todo delete error:', err);
        res.status(500).json({error: 'Unable to delete staff task.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/todos/:id/notes',
    requireSession,
    requireStaffMember,
    async (req: AuthedRequest, res: Response) => {
      try {
        const result = await listStaffTodoNotes(
          db,
          {userId: req.mapleSession!.userId, role: req.mapleSession!.account.role},
          paramStr(req.params.id),
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({notes: result.notes});
      } catch (err) {
        console.error('Staff todo notes list error:', err);
        res.status(500).json({error: 'Unable to load task notes.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/todos/:id/notes',
    csrfMiddleware,
    requireSession,
    requireStaffMember,
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as {body?: unknown};
        const result = await addStaffTodoNote(
          db,
          {
            userId: req.mapleSession!.userId,
            handle: req.mapleSession!.account.handle,
            role: req.mapleSession!.account.role,
          },
          paramStr(req.params.id),
          typeof body.body === 'string' ? body.body : '',
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.status(201).json({note: result.note});
      } catch (err) {
        console.error('Staff todo note create error:', err);
        res.status(500).json({error: 'Unable to save task note.'});
      }
    },
  );
}
