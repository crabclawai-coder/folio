import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('folio', {
  run: (operation: string, data: unknown = {}) => ipcRenderer.invoke('folio:run', operation, data),
  receive: (callback: (event: string, value?: string) => void) => {
    const listen = (_e: unknown, event: string, value?: string) => callback(event, value)
    ipcRenderer.on('folio:event', listen)
    return () => ipcRenderer.removeListener('folio:event', listen)
  },
})
