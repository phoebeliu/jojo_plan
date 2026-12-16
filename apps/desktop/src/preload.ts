import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld("jojo", {
  command: (request: unknown) => ipcRenderer.invoke("jojo:command", request),
  openPreview: (workId: string, projectId: string) =>
    ipcRenderer.invoke("jojo:preview", { workId, projectId }),
  importFiles: (workId: string, projectId: string, options: any = {}) =>
    ipcRenderer.invoke("jojo:import", {
      workId,
      projectId,
      firstPage: options.firstPage,
      lastPage: options.lastPage,
      origin: options.origin,
    }),
  saveKey: (providerId: string, key: string) =>
    ipcRenderer.invoke("jojo:key", { providerId, key }),
  saveMarkdown: (
    workId: string,
    projectId: string,
    versionId: string,
    format = "md",
  ) =>
    ipcRenderer.invoke("jojo:markdown", {
      workId,
      projectId,
      versionId,
      format,
    }),
  export: (request: unknown) => ipcRenderer.invoke("jojo:export", { request }),
  onEvent: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on("jojo:event", handler);
    return () => ipcRenderer.removeListener("jojo:event", handler);
  },
});
