import type { MessageKey } from '../../../shared/i18n/catalog'

/** Tools whose names would mean nothing to most people, in plain words. */
export const PLAIN_TOOLS: Record<string, MessageKey> = {
  overview: 'chat.tool.overview',
  read_chat: 'chat.tool.readChat',
  start_work: 'chat.tool.startWork',
  message_work: 'chat.tool.messageWork',
  review_work: 'chat.tool.reviewWork',
  stop_work: 'chat.tool.stopWork',
  set_check: 'chat.tool.setCheck',
  preview: 'chat.tool.preview',
  mail_search: 'chat.tool.mailSearch',
  mail_read: 'chat.tool.mailRead',
  mail_draft: 'chat.tool.mailDraft',
  set_automation: 'chat.tool.setAutomation',
  list_automations: 'chat.tool.listAutomations',
  remove_automation: 'chat.tool.removeAutomation',
  read_themes: 'chat.tool.readThemes',
  make_theme: 'chat.tool.makeTheme',
  save_theme: 'chat.tool.saveTheme',
}
