import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

const ID = 'virtual:models';
const RESOLVED = '\0' + ID;
const PACKED = 'virtual:packed-model/';
const FILES = { boss: 'boss.glb', bossLow: 'boss-low.glb', player: 'player.glb', playerLow: 'player-low.glb' };

/**
 * Exposes the character files in public/models as loaders, null where a file is missing. The dev server fetches them.
 * A build packs each file into its own script instead, because some hosts serve scripts to visitors but not .glb files.
 */
export function models(): Plugin {
  let dir = '';
  let base = '/';
  let packed = false;
  return {
    name: 'models',
    configResolved(config) {
      dir = resolve(config.publicDir, 'models');
      base = config.base;
      packed = config.command === 'build';
    },
    resolveId: (id) => (id === ID ? RESOLVED : id.startsWith(PACKED) ? '\0' + id : undefined),
    load(id) {
      if (id.startsWith('\0' + PACKED)) return `export default ${JSON.stringify(readFileSync(resolve(dir, id.slice(PACKED.length + 1))).toString('base64'))};`;
      if (id !== RESOLVED) return;
      const entries = Object.entries(FILES).map(([k, f]) => {
        if (!existsSync(resolve(dir, f))) return `${k}: null`;
        return packed ? `${k}: () => import(${JSON.stringify(PACKED + f)}).then((m) => unpack(m.default))` : `${k}: () => fetch(${JSON.stringify(`${base}models/${f}`)}).then((r) => r.arrayBuffer())`;
      });
      return `const unpack = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;\nexport const models = { ${entries.join(', ')} };`;
    },
    configureServer(server) {
      const refresh = (changed: string) => {
        if (!Object.values(FILES).some((f) => resolve(changed) === resolve(dir, f))) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', refresh).on('unlink', refresh).on('change', refresh);
    },
  };
}
