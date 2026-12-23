import { contextBridge, ipcRenderer } from 'electron';
contextBridge.exposeInMainWorld('pfNative', { save: (n: string, p: string, t: string) => ipcRenderer.invoke('save', n, p, t), full: () => ipcRenderer.send('full') });
