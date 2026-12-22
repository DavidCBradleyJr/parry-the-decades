import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/** Link-preview tags need absolute addresses, so they are added only when SITE_URL names where the build will live. */
export function share(): Plugin {
  const site = process.env.SITE_URL?.replace(/\/*$/, '/');
  const text = 'Beat one boss through five decades of graphics, from 1986 wireframe to 2026. Plays in the browser, on desktop or phone.';
  return {
    name: 'share',
    apply: 'build',
    transformIndexHtml() {
      if (!site) return;
      const og = { title: 'Parry the Decades', description: text, type: 'website', url: site, image: `${site}share.jpg`, 'image:width': '1200', 'image:height': '630' };
      return [
        { tag: 'meta', attrs: { name: 'description', content: text } },
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
        ...Object.entries(og).map(([k, content]) => ({ tag: 'meta', attrs: { property: `og:${k}`, content } })),
      ];
    },
    generateBundle() {
      if (site) this.emitFile({ type: 'asset', fileName: 'share.jpg', source: readFileSync('share.jpg') });
    },
  };
}
