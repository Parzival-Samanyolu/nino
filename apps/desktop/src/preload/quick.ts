import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { QuickApi, QuickReply } from '../shared/quick'

// The quick entry box gets these calls and nothing else of the app.
const listen = <T extends unknown[]>(channel: string, fn: (...args: T) => void) => {
  const on = (_e: IpcRendererEvent, ...args: unknown[]) => fn(...(args as T))
  ipcRenderer.on(channel, on)
  return () => void ipcRenderer.removeListener(channel, on)
}
const api: QuickApi = {
  state: () => ipcRenderer.invoke('quick.state'),
  send: (text, to) => ipcRenderer.invoke('quick.send', text, to),
  hide: () => ipcRenderer.invoke('quick.hide'),
  open: () => ipcRenderer.invoke('quick.open'),
  size: (height) => ipcRenderer.send('quick.size', height),
  onShown: (fn) => listen('quick.shown', fn),
  onReply: (fn) => listen<[QuickReply]>('quick.reply', fn),
}
contextBridge.exposeInMainWorld('quick', api)
