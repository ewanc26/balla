/** The page behind the web app: the chrome colour, with the matching scheme. */
export function webPageCss(chrome: string, scheme: 'light' | 'dark'): string {
  return `html, body { background-color: ${chrome}; color-scheme: ${scheme}; }`;
}
