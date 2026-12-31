/** Opens a page of the portal as a link does (a full load, so the server reads the new state). */
export function openPage(href: string): void {
  window.location.assign(href);
}
