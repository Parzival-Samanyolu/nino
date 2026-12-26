import { contextBridge, ipcRenderer } from 'electron'
import type { QuickApi } from '../shared/quick'

// The quick entry box gets these four calls and nothing else of the app.
const api: QuickApi = {
  state: () => ipcRenderer.invoke('quick.state'),
  send: (text, projectId) => ipcRenderer.invoke('quick.send', text, projectId),
  hide: () => ipcRenderer.invoke('quick.hide'),
  onShown: (fn) => {
    const on = () => fn()
    ipcRenderer.on('quick.shown', on)
    return () => void ipcRenderer.removeListener('quick.shown', on)
  },
}
contextBridge.exposeInMainWorld('quick', api)
