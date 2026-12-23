// Pone en index.html la lista de módulos que el navegador descarga a la vez desde el principio (modulepreload).
// Sin ella los iría descubriendo de uno en uno, y con una conexión lenta la carga tarda mucho más.
// Uso, después de añadir o quitar archivos en src/: npm run precarga
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PAGE = join(ROOT, 'index.html');
const FROM = '  <!-- Módulos del juego, para descargarlos a la vez (npm run precarga) -->\n';
const TO = '  <!-- Fin de los módulos -->\n';
// Lo que importan a su vez los módulos de three.js que usa el juego.
const NESTED = { 'three/addons/loaders/GLTFLoader.js': ['three/addons/utils/BufferGeometryUtils.js'] };

const page = () => readFileSync(PAGE, 'utf8');
const importsOf = (code) => [...code.matchAll(/^import\s(?:[^'"]*?from\s+)?'([^']+)'|\bimport\('([^']+)'\)/gm)].map((m) => m[1] ?? m[2]);

// Módulos que se alcanzan desde src/start.js: primero los del menú y luego el resto, en orden de aparición.
export function gameModules() {
  const local = [];
  const external = [];
  const visit = (file) => {
    const path = relative(ROOT, file);
    if (local.includes(path)) return;
    local.push(path);
    for (const spec of importsOf(readFileSync(file, 'utf8'))) {
      if (spec.startsWith('.')) visit(resolve(dirname(file), spec));
      else for (const s of [spec, ...(NESTED[spec] ?? [])]) if (!external.includes(s)) external.push(s);
    }
  };
  visit(join(ROOT, 'src/start.js'));
  return { local, external };
}

export function preloadBlock() {
  const { imports } = JSON.parse(page().match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  const url = (spec) => imports[spec] ?? spec.replace('three/addons/', imports['three/addons/']);
  const { local, external } = gameModules();
  const first = local.indexOf('src/main.js');
  const links = [...local.slice(0, first), ...external.map(url), ...local.slice(first)];
  return FROM + links.map((href) => `  <link rel="modulepreload" href="${href}">\n`).join('') + TO;
}

export const currentBlock = () => page().slice(page().indexOf(FROM), page().indexOf(TO) + TO.length);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const html = page();
  writeFileSync(PAGE, html.includes(FROM) ? html.replace(currentBlock(), preloadBlock) : html.replace('</head>', `${preloadBlock()}</head>`));
  const { local, external } = gameModules();
  console.log(`${local.length} módulos del juego y ${external.length} de three.js`);
}
