export interface LocalPdf extends FileSystemFileHandle {
    queryPermission(): Promise<PermissionState>
    requestPermission(): Promise<PermissionState>
}
type Picker = () => Promise<LocalPdf[]>
export const pickPdf = (window as Window & { showOpenFilePicker?: (options: unknown) => Promise<LocalPdf[]> })
    .showOpenFilePicker
export const selectPdf: Picker = () =>
    pickPdf!.call(window, {
        multiple: false,
        types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }],
    })

export async function fileLink(id: string, handle?: LocalPdf) {
    const service =
        navigator.serviceWorker.controller ?? (await navigator.serviceWorker.getRegistration())?.active
    if (!service) return
    const { port1, port2 } = new MessageChannel()
    try {
        return await new Promise<LocalPdf | true | undefined>((resolve, reject) => {
            const timeout = setTimeout(() => resolve(undefined), 3500)
            port1.onmessage = ({ data }) => {
                clearTimeout(timeout)
                resolve(
                    data === true
                        ? true
                        : data instanceof FileSystemFileHandle
                          ? (data as LocalPdf)
                          : undefined,
                )
            }
            try {
                service.postMessage({ channel: 'xgloss-file', id, action: handle ? 'save' : 'get', handle }, [
                    port2,
                ])
            } catch (error) {
                clearTimeout(timeout)
                reject(error)
            }
        })
    } finally {
        port1.close()
        port2.close()
    }
}
