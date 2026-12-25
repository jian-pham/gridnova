/**
 * `virtual:gridnova-api`: the API model (see extract.ts) as a module, for the reference blocks
 * and the stories' controls. Read once per build; the dev server reads it again when a source
 * of theirs changes and reloads the page if the model changed.
 */
import { API_SOURCES, extractApi, type ApiModel } from './extract.ts';

const ID = 'virtual:gridnova-api';
const RESOLVED = `\0${ID}`;

/** The parts of a Vite dev server the plugin uses (Storybook and Vitest bring different Vites). */
interface DevServer {
  watcher: { on(event: 'change', fn: (file: string) => void): unknown };
  moduleGraph: { getModuleById(id: string): unknown; invalidateModule(mod: never): void };
  ws: { send(payload: { type: 'full-reload' }): void };
}

export function gridnovaApi(): {
  name: string;
  resolveId(id: string): string | undefined;
  load(id: string): string | undefined;
  configureServer(server: DevServer): void;
} {
  let model: ApiModel | null = null;
  let json = '';
  const read = (): string => {
    model ??= extractApi();
    json = JSON.stringify(model);
    return json;
  };
  return {
    name: 'gridnova-api',
    resolveId: (id: string) => (id === ID ? RESOLVED : undefined),
    load(id) {
      if (id !== RESOLVED) return undefined;
      return `export default JSON.parse(${JSON.stringify(read())});`;
    },
    configureServer(server) {
      const sources = API_SOURCES.map((path) => path.replace(/\\/g, '/').toLowerCase());
      let timer: ReturnType<typeof setTimeout> | undefined;
      server.watcher.on('change', (file) => {
        const path = file.replace(/\\/g, '/').toLowerCase();
        if (!sources.some((s) => path.startsWith(s)) || !path.endsWith('.ts')) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          const before = json;
          model = null;
          if (read() === before) return;
          const mod = server.moduleGraph.getModuleById(RESOLVED);
          if (mod) server.moduleGraph.invalidateModule(mod as never);
          server.ws.send({ type: 'full-reload' });
        }, 300);
      });
    },
  };
}
