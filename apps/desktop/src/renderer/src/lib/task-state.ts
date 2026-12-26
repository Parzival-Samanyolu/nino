import type { TaskItem } from '@harness/core/tasks'
import type { MessageKey } from '../../../shared/i18n/catalog'

/** How a task stands, in words. */
export const TASK_STATE: Record<TaskItem['state'], MessageKey> = {
  approval: 'shell.status.waiting',
  question: 'bots.sidebar.hasQuestion',
  review: 'shell.tasks.review',
  working: 'bots.sidebar.working',
  done: 'common.done',
  stopped: 'shell.tasks.stopped',
  failed: 'shell.tasks.failed',
}
