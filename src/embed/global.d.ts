/** The contract `extension/bookmarksApp.js` uses (`drive/drive.js` provides it). */
interface Window {
  DavflareDrive?: {
    mount(target: HTMLElement, instanceUrl: string): void
    reload(): void
  }
}
