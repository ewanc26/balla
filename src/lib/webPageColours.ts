import { Platform } from 'react-native';
import { webPageCss } from './webPageColoursModel.ts';

// On the web the app is drawn inside a page whose own background (white by
// default) shows wherever the app does not reach: behind iOS Safari's status
// bar and toolbar, and when the page is pulled past its ends. Paint that page,
// and the browser's theme colour, in the chrome colour the header and tab bar
// use, so the edges match the app in every theme.

const styleId = 'balla-page-colours';

export function installWebPageColours(chrome: string, scheme: 'light' | 'dark'): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  let style = document.getElementById(styleId);
  if (!style) {
    style = document.createElement('style');
    style.id = styleId;
    document.head.appendChild(style);
  }
  const css = webPageCss(chrome, scheme);
  if (style.textContent !== css) style.textContent = css;

  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    document.head.appendChild(meta);
  }
  if (meta.getAttribute('content') !== chrome) meta.setAttribute('content', chrome);
}
