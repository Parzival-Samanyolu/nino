import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { PanelApi } from '../shared/panel'

// The panel at the menu bar icon gets these calls and nothing else of the app.
const listen = <T extends unknown[]>(channel: string, fn: (...args: T) => void) => {
  const on = (_e: IpcRendererEvent, ...args: unknown[]) => fn(...(args as T))
  ipcRenderer.on(channel, on)
  return () => void ipcRenderer.removeListener(channel, on)
}
const api: PanelApi = {
  state: () => ipcRenderer.invoke('panel.state'),
  ready: () => ipcRenderer.send('panel.ready'),
  act: (a) => ipcRenderer.send('panel.act', a),
  hide: () => ipcRenderer.send('panel.hide'),
  size: (height) => ipcRenderer.send('panel.size', height),
  onShown: (fn) => listen<[boolean]>('panel.shown', fn),
  onChanged: (fn) => listen('panel.changed', fn),
  onClosing: (fn) => listen('panel.closing', fn),
}
contextBridge.exposeInMainWorld('panel', api)
