// languages: a la izquierda tus lenguajes (barras de cuadrados que se cargan como una batería) y a la
// derecha tus proyectos destacados: 4 piezas con carpeta verde (scripts/projects.json) que forman una
// sola tarjeta y se pueden enlazar una a una desde el README (project-1 ... project-4).
// Lee el uso real de lenguajes de tus repositorios (no forks). Con INCLUDE_PRIVATE=true cuenta también los privados.
// Uso: node scripts/languages.mjs          (necesita GITHUB_TOKEN)
//      node scripts/languages.mjs --demo   (datos de ejemplo para probar)
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const USER = process.env.GITHUB_USER || process.env.GITHUB_REPOSITORY_OWNER || 'tu-usuario';
// Para contar tus repos privados hace falta INCLUDE_PRIVATE=true y un token personal con permiso
// de lectura en el secreto LANGUAGES_TOKEN (el token automático del workflow no puede leerlos).
const TOKEN = process.env.LANGUAGES_TOKEN || process.env.GITHUB_TOKEN;
const INCLUDE_PRIVATE = process.env.INCLUDE_PRIVATE === 'true';
const OUT = process.env.OUTPUT_DIR || 'dist';
const DEMO = process.argv.includes('--demo');

// ---- configuración (edita aquí) -------------------------------------------
const MAX_ROWS = 7;                                   // cuántos lenguajes se muestran
const EXCLUDE = ['Dockerfile', 'Makefile', 'Batchfile', 'Jupyter Notebook']; // no se cuentan
const MERGE = { C: 'C / C++', 'C++': 'C / C++' };     // lenguajes que se juntan en una fila
// Lenguajes que quieres que salgan SIEMPRE, aunque GitHub no los detecte en tus repos.
// El número es el nivel de la barra respecto al lenguaje más usado (0.1 = muy poco, 1 = igual que el primero).
// Si GitHub detecta ese lenguaje con más uso del indicado, se usa el real. Borra una línea para quitarlo.
const MANUAL = { HTML: 0.5, CSS: 0.45, SQL: 0.4 };
// -----------------------------------------------------------------------------

const W = 880, GAP_CARDS = 20, CARD_W = (W - GAP_CARDS) / 2; // dos tarjetas de 430 px
const PAD = 24, ROW = 32, CELL = 16, GAP = 6, PITCH = CELL + GAP;
const SEGMENTS = 12;                                    // cuadrados por barra (la tarjeta es la mitad de ancha)
const BAR_X = CARD_W - PAD - (SEGMENTS * PITCH - GAP);  // la barra termina donde acaba la tarjeta
const HEAD = 52;
const N_SLOTS = 4;                                      // proyectos destacados: 4 sub-bloques
const BGAP = 12, BH = 106, BW = (CARD_W - 2 * PAD - BGAP) / 2; // cuadrícula 2x2
const STEP = 0.3;   // segundos entre un bloque y el siguiente (más alto = más lento)
const FLASH = 0.6;  // duración del parpadeo con el que se enciende cada bloque
const HOLD = 3;     // segundos que se queda la batería completa antes de vaciarse (de atrás hacia delante)
const DISSOLVE = 0.9; // segundos que tarda cada bloque en desvanecerse al vaciarse
const PAUSE = 1;    // segundos con todo apagado antes de volver a cargar

const THEMES = {
  dark: { card: '#0d1117', border: '#1f2630', title: '#8b949e', name: '#c9d1d9', empty: '#161b22', chip: '#161b22', chipBorder: '#2a313c', fBack: '#26a641', fFront: '#39d353', gChip: '#0e2a17', gChipBorder: '#1f6f31', gText: '#56d364',
    high: '#39d353', mid: '#26a641', low: '#006d32' },
  light: { card: '#ffffff', border: '#d0d7de', title: '#57606a', name: '#24292f', empty: '#ebedf0', chip: '#f6f8fa', chipBorder: '#d0d7de', fBack: '#216e39', fFront: '#30a14e', gChip: '#dafbe1', gChipBorder: '#4ac26b', gText: '#1a7f37',
    high: '#216e39', mid: '#30a14e', low: '#9be9a8' },
};

async function fetchLanguages() {
  const scope = INCLUDE_PRIVATE ? 'ownerAffiliations:OWNER' : 'ownerAffiliations:OWNER,privacy:PUBLIC'; // solo tus repos
  const query = `query($login:String!,$after:String){user(login:$login){
    repositories(first:100,after:$after,${scope},isFork:false){
      pageInfo{hasNextPage endCursor}
      nodes{languages(first:20,orderBy:{field:SIZE,direction:DESC}){edges{size node{name}}}}}}}`;
  const bytes = new Map();
  let after = null;
  for (let page = 0; page < 10; page++) {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `bearer ${TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'languages-card' },
      body: JSON.stringify({ query, variables: { login: USER, after } }),
    });
    const json = await res.json();
    if (!res.ok || json.errors || !json.data?.user) {
      throw new Error('Error al consultar GitHub: ' + JSON.stringify(json.errors || json.message || res.status));
    }
    const repos = json.data.user.repositories;
    for (const repo of repos.nodes) {
      for (const { size, node } of repo.languages.edges) {
        const name = MERGE[node.name] || node.name;
        if (EXCLUDE.includes(node.name)) continue;
        bytes.set(name, (bytes.get(name) || 0) + size);
      }
    }
    if (!repos.pageInfo.hasNextPage) break;
    after = repos.pageInfo.endCursor;
  }
  return bytes;
}

function demoLanguages() {
  return new Map([['Java', 520000], ['Python', 470000], ['Kotlin', 330000], ['JavaScript', 300000],
    ['SQL', 280000], ['C / C++', 250000], ['PHP', 150000], ['HTML', 90000]]);
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Lenguajes de un repo (los 3 con más código), para las etiquetas verdes de cada proyecto.
async function repoLanguages(repo) {
  const [owner, name] = String(repo || '').split('/');
  if (!owner || !name || DEMO || !TOKEN) return [];
  try {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `bearer ${TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'languages-card' },
      body: JSON.stringify({
        query: 'query($o:String!,$n:String!){repository(owner:$o,name:$n){languages(first:6,orderBy:{field:SIZE,direction:DESC}){edges{node{name}}}}}',
        variables: { o: owner, n: name },
      }),
    });
    const json = await res.json();
    const edges = json.data?.repository?.languages?.edges || [];
    return edges.map((e) => e.node.name).filter((n) => !EXCLUDE.includes(n)).slice(0, 3);
  } catch (e) {
    console.warn(`No se pudieron leer los lenguajes de ${repo}: ${e.message}`);
    return [];
  }
}

// scripts/projects.json: name, description y, para las etiquetas, "repo" (automático) o "languages" (a mano).
async function loadProjects() {
  let list;
  try {
    list = JSON.parse(readFileSync(new URL('./projects.json', import.meta.url), 'utf8'));
  } catch {
    return []; // sin projects.json se dibujan los 4 huecos vacíos
  }
  list = (Array.isArray(list) ? list : []).filter((p) => p && p.name).slice(0, N_SLOTS);
  for (const p of list) {
    p.langs = Array.isArray(p.languages) && p.languages.length ? p.languages : await repoLanguages(p.repo);
  }
  return list;
}

const cut = (str, n) => (str.length > n ? str.slice(0, n - 1).trimEnd() + '…' : str);

function wrap(text, width, maxLines) {
  const lines = []; let line = '';
  for (const w of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${w}` : w;
    if (next.length <= width) line = next;
    else { if (line) lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length >= width ? cut(last, width) : last + '…';
  }
  return lines.map((l) => cut(l, width));
}

// ---- medidas compartidas ------------------------------------------------------
const COL_W = CARD_W / 2;               // la tarjeta de proyectos se corta en 4 piezas de 215 px de ancho
const ROW1 = HEAD + BH + BGAP / 2;      // alto de las dos piezas de arriba
const cardHeight = (rows) => Math.max(HEAD + rows.length * ROW + PAD - 6, HEAD + 2 * BH + BGAP + PAD);

const MONO = "ui-monospace,SFMono-Regular,'JetBrains Mono','DejaVu Sans Mono',Consolas,monospace";
const SANS = "-apple-system,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif";
const frame = (t, H) => `<rect x="0.5" y="0.5" width="${CARD_W - 1}" height="${H - 1}" rx="14" fill="${t.card}" stroke="${t.border}"/>`;

// ---- tarjeta de lenguajes (izquierda) --------------------------------------------
function languagesSvg(rows, t, H) {
  const top = rows[0].bytes;
  let rects = '', labels = '';
  rows.forEach((r, ri) => {
    const ratio = r.bytes / top;
    const filled = Math.max(1, Math.round(ratio * SEGMENTS));
    const color = ratio >= 0.7 ? t.high : ratio >= 0.4 ? t.mid : t.low;
    const y = HEAD + ri * ROW;
    labels += `<text class="n" x="${PAD}" y="${y + 13}">${esc(r.name)}</text>`;
    for (let i = 0; i < SEGMENTS; i++) {
      const x = BAR_X + i * PITCH;
      rects += `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="3" fill="${t.empty}"/>`;
      if (i < filled) {
        // el grupo controla la carga (de izquierda a derecha) y el rect la descarga (de derecha a izquierda)
        const st = `animation-delay:${(0.4 + ri * 0.12).toFixed(2)}s`;
        const j = filled - 1 - i; // distancia al final de su barra
        rects += `<g class="s" style="animation-name:c${i};${st}"><rect class="s" x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="3" fill="${color}" style="animation-name:d${j};${st}"/></g>`;
      }
    }
  });

  // ciclo: carga (izq -> der) -> batería llena -> descarga (der -> izq, desvaneciéndose) -> pausa
  const maxFilled = Math.max(...rows.map((r) => Math.max(1, Math.round((r.bytes / top) * SEGMENTS))));
  const offStart = (SEGMENTS - 1) * STEP + FLASH + HOLD;
  const CYCLE = offStart + (maxFilled - 1) * STEP + DISSOLVE + PAUSE;
  const pct = (sec) => +((sec / CYCLE) * 100).toFixed(3);
  let frames = '';
  for (let i = 0; i < SEGMENTS; i++) { // carga del bloque i
    const on = i * STEP;
    frames += `@keyframes c${i}{0%,${pct(on)}%{opacity:0}${pct(on + FLASH * 0.15)}%{opacity:1}${pct(on + FLASH * 0.35)}%{opacity:.25}${pct(on + FLASH * 0.55)}%{opacity:1}${pct(on + FLASH * 0.75)}%{opacity:.5}${pct(on + FLASH)}%,100%{opacity:1}}\n`;
  }
  for (let j = 0; j < maxFilled; j++) { // descarga: el bloque a j posiciones del final de su barra
    const off = offStart + j * STEP;
    frames += `@keyframes d${j}{0%,${pct(off)}%{opacity:1}${pct(off + DISSOLVE * 0.15)}%{opacity:.55}${pct(off + DISSOLVE * 0.3)}%{opacity:1}${pct(off + DISSOLVE * 0.45)}%{opacity:.35}${pct(off + DISSOLVE * 0.6)}%{opacity:.8}${pct(off + DISSOLVE)}%,100%{opacity:0}}\n`;
  }

  const css = `
.n{font:16px ${MONO};fill:${t.name}}
.h{font:700 12px ${SANS};fill:${t.title};letter-spacing:2.4px}
.s{animation-duration:${CYCLE.toFixed(2)}s;animation-iteration-count:infinite;animation-timing-function:linear;animation-fill-mode:backwards}
${frames}@media (prefers-reduced-motion:reduce){.s{animation:none!important}}`;

  const W2 = CARD_W + GAP_CARDS; // la imagen incluye el hueco de 20 px hasta la tarjeta de proyectos
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W2} ${H}" width="${W2}" height="${H}" role="img" aria-label="languages: lenguajes más usados por ${USER}">
<title>languages · ${USER}</title>
<style>${css}</style>
${frame(t, H)}
<text class="h" x="${PAD}" y="36">LANGUAGES</text>
${labels}${rects}
</svg>`;
}

// ---- tarjeta de proyectos: 4 piezas, cada una enlazable desde el README ------------------
// Las 4 piezas se pegan sin huecos y juntas forman una sola tarjeta con borde redondeado.
const FOLDER_BACK = 'M2 6.5C2 5.4 2.9 4.5 4 4.5H9.2L11.5 7H20C21.1 7 22 7.9 22 9V18.5C22 19.6 21.1 20.5 20 20.5H4C2.9 20.5 2 19.6 2 18.5Z';
const FOLDER_FRONT = 'M2 10.5C2 9.4 2.9 8.5 4 8.5H20C21.1 8.5 22 9.4 22 10.5V18.5C22 19.6 21.1 20.5 20 20.5H4C2.9 20.5 2 19.6 2 18.5Z';

function projectTile(i, p, t, H) {
  const col = i % 2, row = Math.floor(i / 2);
  const vx = col * COL_W, vy = row === 0 ? 0 : ROW1;      // trozo de la tarjeta que enseña esta pieza
  const vw = COL_W, vh = row === 0 ? ROW1 : H - ROW1;
  const bx = PAD + col * (BW + BGAP), by = HEAD + row * (BH + BGAP);
  const delay = (0.3 + i * 0.15).toFixed(2);

  let block;
  if (!p) {
    block = `<rect x="${bx}" y="${by}" width="${BW}" height="${BH}" rx="10" fill="none" stroke="${t.chipBorder}" stroke-dasharray="4 4"/>` +
      `<text class="pd" x="${bx + BW / 2}" y="${by + BH / 2 - 2}" text-anchor="middle">free slot</text>` +
      `<text class="pd" x="${bx + BW / 2}" y="${by + BH / 2 + 14}" text-anchor="middle">projects.json</text>`;
  } else {
    const folder = `<g transform="translate(${bx + 12} ${by + 12}) scale(0.92)"><path d="${FOLDER_BACK}" fill="${t.fBack}"/><path d="${FOLDER_FRONT}" fill="${t.fFront}"/></g>`;
    const lines = wrap(p.description || '', 28, 2)
      .map((l, k) => `<text class="pd" x="${bx + 12}" y="${by + 54 + k * 14}">${esc(l)}</text>`).join('');
    let chips = '', cx = bx + 12;
    for (const lang of (p.langs || []).slice(0, 3)) { // lenguajes del proyecto, en verde
      const label = cut(String(lang), 12), w = Math.round(label.length * 6.1 + 14);
      if (cx + w > bx + BW - 12) break;
      chips += `<rect x="${cx}" y="${by + BH - 30}" width="${w}" height="18" rx="9" fill="${t.gChip}" stroke="${t.gChipBorder}"/>` +
        `<text class="pc" x="${cx + w / 2}" y="${by + BH - 17.5}" text-anchor="middle">${esc(label)}</text>`;
      cx += w + 6;
    }
    block = `<rect x="${bx}" y="${by}" width="${BW}" height="${BH}" rx="10" fill="${t.chip}" stroke="${t.chipBorder}"/>${folder}` +
      `<text class="pn" x="${bx + 40}" y="${by + 28}">${esc(cut(String(p.name), 15))}</text>${lines}${chips}`;
  }

  const css = `
.h{font:700 12px ${SANS};fill:${t.title};letter-spacing:2.4px}
.pn{font:700 13px ${MONO};fill:${t.name}}
.pd{font:11px ${SANS};fill:${t.title}}
.pc{font:10px ${MONO};fill:${t.gText}}
.p{animation:pin .5s ease-out backwards}
@keyframes pin{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.p{animation:none!important}}`;

  const name = p ? esc(String(p.name)) : 'free slot';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw}" height="${vh}" role="img" aria-label="featured project: ${name}">
<title>${name}</title>
<style>${css}</style>
${frame(t, H)}
${i === 0 ? `<text class="h" x="${PAD}" y="36">FEATURED PROJECTS</text>` : ''}
<g class="p" style="animation-delay:${delay}s">${block}</g>
</svg>`;
}

if (!DEMO && !TOKEN) { console.error('Falta GITHUB_TOKEN (o usa --demo).'); process.exit(1); }
const bytes = DEMO ? demoLanguages() : await fetchLanguages();
if (!DEMO) {
  console.log('Detectado en tus repos:', [...bytes.entries()].sort((a, b) => b[1] - a[1]).map(([n, b]) => `${n} (${b})`).join(', ') || 'nada');
}
const topBytes = Math.max(0, ...bytes.values());
for (const [name, level] of Object.entries(MANUAL)) {
  bytes.set(name, Math.max(bytes.get(name) || 0, level * topBytes));
}
const rows = [...bytes.entries()].map(([name, b]) => ({ name, bytes: b }))
  .sort((a, b) => b.bytes - a.bytes).slice(0, MAX_ROWS);
if (!rows.length) throw new Error('No se encontró ningún lenguaje en tus repositorios.');
const projects = await loadProjects();
const H = cardHeight(rows);
mkdirSync(OUT, { recursive: true });
for (const name of ['dark', 'light']) {
  writeFileSync(join(OUT, `languages-${name}.svg`), languagesSvg(rows, THEMES[name], H));
  for (let i = 0; i < N_SLOTS; i++) {
    writeFileSync(join(OUT, `project-${i + 1}-${name}.svg`), projectTile(i, projects[i], THEMES[name], H));
  }
}
console.log(`languages | ${DEMO ? '(demo)' : USER} | repos ${INCLUDE_PRIVATE ? 'públicos y privados' : 'públicos'} | ${rows.map((r) => r.name).join(', ')} | ${projects.length} proyectos | 1 + ${N_SLOTS} SVG por tema`);// languages: a la izquierda tus lenguajes (barras de cuadrados que se cargan como una batería) y a la
// derecha tus proyectos destacados: 4 piezas con carpeta verde (scripts/projects.json) que forman una
// sola tarjeta y se pueden enlazar una a una desde el README (project-1 ... project-4).
// Lee el uso real de lenguajes de tus repositorios (no forks). Con INCLUDE_PRIVATE=true cuenta también los privados.
// Uso: node scripts/languages.mjs          (necesita GITHUB_TOKEN)
//      node scripts/languages.mjs --demo   (datos de ejemplo para probar)
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const USER = process.env.GITHUB_USER || process.env.GITHUB_REPOSITORY_OWNER || 'tu-usuario';
// Para contar tus repos privados hace falta INCLUDE_PRIVATE=true y un token personal con permiso
// de lectura en el secreto LANGUAGES_TOKEN (el token automático del workflow no puede leerlos).
const TOKEN = process.env.LANGUAGES_TOKEN || process.env.GITHUB_TOKEN;
const INCLUDE_PRIVATE = process.env.INCLUDE_PRIVATE === 'true';
const OUT = process.env.OUTPUT_DIR || 'dist';
const DEMO = process.argv.includes('--demo');

// ---- configuración (edita aquí) -------------------------------------------
const MAX_ROWS = 7;                                   // cuántos lenguajes se muestran
const EXCLUDE = ['Dockerfile', 'Makefile', 'Batchfile', 'Jupyter Notebook']; // no se cuentan
const MERGE = { C: 'C / C++', 'C++': 'C / C++' };     // lenguajes que se juntan en una fila
// Lenguajes que quieres que salgan SIEMPRE, aunque GitHub no los detecte en tus repos.
// El número es el nivel de la barra respecto al lenguaje más usado (0.1 = muy poco, 1 = igual que el primero).
// Si GitHub detecta ese lenguaje con más uso del indicado, se usa el real. Borra una línea para quitarlo.
const MANUAL = { HTML: 0.5, CSS: 0.45, SQL: 0.4 };
// -----------------------------------------------------------------------------

const W = 880, GAP_CARDS = 20, CARD_W = (W - GAP_CARDS) / 2; // dos tarjetas de 430 px
const PAD = 24, ROW = 32, CELL = 16, GAP = 6, PITCH = CELL + GAP;
const SEGMENTS = 12;                                    // cuadrados por barra (la tarjeta es la mitad de ancha)
const BAR_X = CARD_W - PAD - (SEGMENTS * PITCH - GAP);  // la barra termina donde acaba la tarjeta
const HEAD = 52;
const N_SLOTS = 4;                                      // proyectos destacados: 4 sub-bloques
const BGAP = 12, BH = 106, BW = (CARD_W - 2 * PAD - BGAP) / 2; // cuadrícula 2x2
const STEP = 0.3;   // segundos entre un bloque y el siguiente (más alto = más lento)
const FLASH = 0.6;  // duración del parpadeo con el que se enciende cada bloque
const HOLD = 3;     // segundos que se queda la batería completa antes de vaciarse (de atrás hacia delante)
const DISSOLVE = 0.9; // segundos que tarda cada bloque en desvanecerse al vaciarse
const PAUSE = 1;    // segundos con todo apagado antes de volver a cargar

const THEMES = {
  dark: { card: '#0d1117', border: '#1f2630', title: '#8b949e', name: '#c9d1d9', empty: '#161b22', chip: '#161b22', chipBorder: '#2a313c', fBack: '#26a641', fFront: '#39d353', gChip: '#0e2a17', gChipBorder: '#1f6f31', gText: '#56d364',
    high: '#39d353', mid: '#26a641', low: '#006d32' },
  light: { card: '#ffffff', border: '#d0d7de', title: '#57606a', name: '#24292f', empty: '#ebedf0', chip: '#f6f8fa', chipBorder: '#d0d7de', fBack: '#216e39', fFront: '#30a14e', gChip: '#dafbe1', gChipBorder: '#4ac26b', gText: '#1a7f37',
    high: '#216e39', mid: '#30a14e', low: '#9be9a8' },
};

async function fetchLanguages() {
  const scope = INCLUDE_PRIVATE ? 'ownerAffiliations:OWNER' : 'ownerAffiliations:OWNER,privacy:PUBLIC'; // solo tus repos
  const query = `query($login:String!,$after:String){user(login:$login){
    repositories(first:100,after:$after,${scope},isFork:false){
      pageInfo{hasNextPage endCursor}
      nodes{languages(first:20,orderBy:{field:SIZE,direction:DESC}){edges{size node{name}}}}}}}`;
  const bytes = new Map();
  let after = null;
  for (let page = 0; page < 10; page++) {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `bearer ${TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'languages-card' },
      body: JSON.stringify({ query, variables: { login: USER, after } }),
    });
    const json = await res.json();
    if (!res.ok || json.errors || !json.data?.user) {
      throw new Error('Error al consultar GitHub: ' + JSON.stringify(json.errors || json.message || res.status));
    }
    const repos = json.data.user.repositories;
    for (const repo of repos.nodes) {
      for (const { size, node } of repo.languages.edges) {
        const name = MERGE[node.name] || node.name;
        if (EXCLUDE.includes(node.name)) continue;
        bytes.set(name, (bytes.get(name) || 0) + size);
      }
    }
    if (!repos.pageInfo.hasNextPage) break;
    after = repos.pageInfo.endCursor;
  }
  return bytes;
}

function demoLanguages() {
  return new Map([['Java', 520000], ['Python', 470000], ['Kotlin', 330000], ['JavaScript', 300000],
    ['SQL', 280000], ['C / C++', 250000], ['PHP', 150000], ['HTML', 90000]]);
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Lenguajes de un repo (los 3 con más código), para las etiquetas verdes de cada proyecto.
async function repoLanguages(repo) {
  const [owner, name] = String(repo || '').split('/');
  if (!owner || !name || DEMO || !TOKEN) return [];
  try {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `bearer ${TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'languages-card' },
      body: JSON.stringify({
        query: 'query($o:String!,$n:String!){repository(owner:$o,name:$n){languages(first:6,orderBy:{field:SIZE,direction:DESC}){edges{node{name}}}}}',
        variables: { o: owner, n: name },
      }),
    });
    const json = await res.json();
    const edges = json.data?.repository?.languages?.edges || [];
    return edges.map((e) => e.node.name).filter((n) => !EXCLUDE.includes(n)).slice(0, 3);
  } catch (e) {
    console.warn(`No se pudieron leer los lenguajes de ${repo}: ${e.message}`);
    return [];
  }
}

// scripts/projects.json: name, description y, para las etiquetas, "repo" (automático) o "languages" (a mano).
async function loadProjects() {
  let list;
  try {
    list = JSON.parse(readFileSync(new URL('./projects.json', import.meta.url), 'utf8'));
  } catch {
    return []; // sin projects.json se dibujan los 4 huecos vacíos
  }
  list = (Array.isArray(list) ? list : []).filter((p) => p && p.name).slice(0, N_SLOTS);
  for (const p of list) {
    p.langs = Array.isArray(p.languages) && p.languages.length ? p.languages : await repoLanguages(p.repo);
  }
  return list;
}

const cut = (str, n) => (str.length > n ? str.slice(0, n - 1).trimEnd() + '…' : str);

function wrap(text, width, maxLines) {
  const lines = []; let line = '';
  for (const w of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${w}` : w;
    if (next.length <= width) line = next;
    else { if (line) lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length >= width ? cut(last, width) : last + '…';
  }
  return lines.map((l) => cut(l, width));
}

// ---- medidas compartidas ------------------------------------------------------
const COL_W = CARD_W / 2;               // la tarjeta de proyectos se corta en 4 piezas de 215 px de ancho
const ROW1 = HEAD + BH + BGAP / 2;      // alto de las dos piezas de arriba
const cardHeight = (rows) => Math.max(HEAD + rows.length * ROW + PAD - 6, HEAD + 2 * BH + BGAP + PAD);

const MONO = "ui-monospace,SFMono-Regular,'JetBrains Mono','DejaVu Sans Mono',Consolas,monospace";
const SANS = "-apple-system,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif";
const frame = (t, H) => `<rect x="0.5" y="0.5" width="${CARD_W - 1}" height="${H - 1}" rx="14" fill="${t.card}" stroke="${t.border}"/>`;

// ---- tarjeta de lenguajes (izquierda) --------------------------------------------
function languagesSvg(rows, t, H) {
  const top = rows[0].bytes;
  let rects = '', labels = '';
  rows.forEach((r, ri) => {
    const ratio = r.bytes / top;
    const filled = Math.max(1, Math.round(ratio * SEGMENTS));
    const color = ratio >= 0.7 ? t.high : ratio >= 0.4 ? t.mid : t.low;
    const y = HEAD + ri * ROW;
    labels += `<text class="n" x="${PAD}" y="${y + 13}">${esc(r.name)}</text>`;
    for (let i = 0; i < SEGMENTS; i++) {
      const x = BAR_X + i * PITCH;
      rects += `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="3" fill="${t.empty}"/>`;
      if (i < filled) {
        // el grupo controla la carga (de izquierda a derecha) y el rect la descarga (de derecha a izquierda)
        const st = `animation-delay:${(0.4 + ri * 0.12).toFixed(2)}s`;
        const j = filled - 1 - i; // distancia al final de su barra
        rects += `<g class="s" style="animation-name:c${i};${st}"><rect class="s" x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="3" fill="${color}" style="animation-name:d${j};${st}"/></g>`;
      }
    }
  });

  // ciclo: carga (izq -> der) -> batería llena -> descarga (der -> izq, desvaneciéndose) -> pausa
  const maxFilled = Math.max(...rows.map((r) => Math.max(1, Math.round((r.bytes / top) * SEGMENTS))));
  const offStart = (SEGMENTS - 1) * STEP + FLASH + HOLD;
  const CYCLE = offStart + (maxFilled - 1) * STEP + DISSOLVE + PAUSE;
  const pct = (sec) => +((sec / CYCLE) * 100).toFixed(3);
  let frames = '';
  for (let i = 0; i < SEGMENTS; i++) { // carga del bloque i
    const on = i * STEP;
    frames += `@keyframes c${i}{0%,${pct(on)}%{opacity:0}${pct(on + FLASH * 0.15)}%{opacity:1}${pct(on + FLASH * 0.35)}%{opacity:.25}${pct(on + FLASH * 0.55)}%{opacity:1}${pct(on + FLASH * 0.75)}%{opacity:.5}${pct(on + FLASH)}%,100%{opacity:1}}\n`;
  }
  for (let j = 0; j < maxFilled; j++) { // descarga: el bloque a j posiciones del final de su barra
    const off = offStart + j * STEP;
    frames += `@keyframes d${j}{0%,${pct(off)}%{opacity:1}${pct(off + DISSOLVE * 0.15)}%{opacity:.55}${pct(off + DISSOLVE * 0.3)}%{opacity:1}${pct(off + DISSOLVE * 0.45)}%{opacity:.35}${pct(off + DISSOLVE * 0.6)}%{opacity:.8}${pct(off + DISSOLVE)}%,100%{opacity:0}}\n`;
  }

  const css = `
.n{font:16px ${MONO};fill:${t.name}}
.h{font:700 12px ${SANS};fill:${t.title};letter-spacing:2.4px}
.s{animation-duration:${CYCLE.toFixed(2)}s;animation-iteration-count:infinite;animation-timing-function:linear;animation-fill-mode:backwards}
${frames}@media (prefers-reduced-motion:reduce){.s{animation:none!important}}`;

  const W2 = CARD_W + GAP_CARDS; // la imagen incluye el hueco de 20 px hasta la tarjeta de proyectos
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W2} ${H}" width="${W2}" height="${H}" role="img" aria-label="languages: lenguajes más usados por ${USER}">
<title>languages · ${USER}</title>
<style>${css}</style>
${frame(t, H)}
<text class="h" x="${PAD}" y="36">LANGUAGES</text>
${labels}${rects}
</svg>`;
}

// ---- tarjeta de proyectos: 4 piezas, cada una enlazable desde el README ------------------
// Las 4 piezas se pegan sin huecos y juntas forman una sola tarjeta con borde redondeado.
const FOLDER_BACK = 'M2 6.5C2 5.4 2.9 4.5 4 4.5H9.2L11.5 7H20C21.1 7 22 7.9 22 9V18.5C22 19.6 21.1 20.5 20 20.5H4C2.9 20.5 2 19.6 2 18.5Z';
const FOLDER_FRONT = 'M2 10.5C2 9.4 2.9 8.5 4 8.5H20C21.1 8.5 22 9.4 22 10.5V18.5C22 19.6 21.1 20.5 20 20.5H4C2.9 20.5 2 19.6 2 18.5Z';

function projectTile(i, p, t, H) {
  const col = i % 2, row = Math.floor(i / 2);
  const vx = col * COL_W, vy = row === 0 ? 0 : ROW1;      // trozo de la tarjeta que enseña esta pieza
  const vw = COL_W, vh = row === 0 ? ROW1 : H - ROW1;
  const bx = PAD + col * (BW + BGAP), by = HEAD + row * (BH + BGAP);
  const delay = (0.3 + i * 0.15).toFixed(2);

  let block;
  if (!p) {
    block = `<rect x="${bx}" y="${by}" width="${BW}" height="${BH}" rx="10" fill="none" stroke="${t.chipBorder}" stroke-dasharray="4 4"/>` +
      `<text class="pd" x="${bx + BW / 2}" y="${by + BH / 2 - 2}" text-anchor="middle">free slot</text>` +
      `<text class="pd" x="${bx + BW / 2}" y="${by + BH / 2 + 14}" text-anchor="middle">projects.json</text>`;
  } else {
    const folder = `<g transform="translate(${bx + 12} ${by + 12}) scale(0.92)"><path d="${FOLDER_BACK}" fill="${t.fBack}"/><path d="${FOLDER_FRONT}" fill="${t.fFront}"/></g>`;
    const lines = wrap(p.description || '', 28, 2)
      .map((l, k) => `<text class="pd" x="${bx + 12}" y="${by + 54 + k * 14}">${esc(l)}</text>`).join('');
    let chips = '', cx = bx + 12;
    for (const lang of (p.langs || []).slice(0, 3)) { // lenguajes del proyecto, en verde
      const label = cut(String(lang), 12), w = Math.round(label.length * 6.1 + 14);
      if (cx + w > bx + BW - 12) break;
      chips += `<rect x="${cx}" y="${by + BH - 30}" width="${w}" height="18" rx="9" fill="${t.gChip}" stroke="${t.gChipBorder}"/>` +
        `<text class="pc" x="${cx + w / 2}" y="${by + BH - 17.5}" text-anchor="middle">${esc(label)}</text>`;
      cx += w + 6;
    }
    block = `<rect x="${bx}" y="${by}" width="${BW}" height="${BH}" rx="10" fill="${t.chip}" stroke="${t.chipBorder}"/>${folder}` +
      `<text class="pn" x="${bx + 40}" y="${by + 28}">${esc(cut(String(p.name), 15))}</text>${lines}${chips}`;
  }

  const css = `
.h{font:700 12px ${SANS};fill:${t.title};letter-spacing:2.4px}
.pn{font:700 13px ${MONO};fill:${t.name}}
.pd{font:11px ${SANS};fill:${t.title}}
.pc{font:10px ${MONO};fill:${t.gText}}
.p{animation:pin .5s ease-out backwards}
@keyframes pin{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.p{animation:none!important}}`;

  const name = p ? esc(String(p.name)) : 'free slot';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw}" height="${vh}" role="img" aria-label="featured project: ${name}">
<title>${name}</title>
<style>${css}</style>
${frame(t, H)}
${i === 0 ? `<text class="h" x="${PAD}" y="36">FEATURED PROJECTS</text>` : ''}
<g class="p" style="animation-delay:${delay}s">${block}</g>
</svg>`;
}

if (!DEMO && !TOKEN) { console.error('Falta GITHUB_TOKEN (o usa --demo).'); process.exit(1); }
const bytes = DEMO ? demoLanguages() : await fetchLanguages();
if (!DEMO) {
  console.log('Detectado en tus repos:', [...bytes.entries()].sort((a, b) => b[1] - a[1]).map(([n, b]) => `${n} (${b})`).join(', ') || 'nada');
}
const topBytes = Math.max(0, ...bytes.values());
for (const [name, level] of Object.entries(MANUAL)) {
  bytes.set(name, Math.max(bytes.get(name) || 0, level * topBytes));
}
const rows = [...bytes.entries()].map(([name, b]) => ({ name, bytes: b }))
  .sort((a, b) => b.bytes - a.bytes).slice(0, MAX_ROWS);
if (!rows.length) throw new Error('No se encontró ningún lenguaje en tus repositorios.');
const projects = await loadProjects();
const H = cardHeight(rows);
mkdirSync(OUT, { recursive: true });
for (const name of ['dark', 'light']) {
  writeFileSync(join(OUT, `languages-${name}.svg`), languagesSvg(rows, THEMES[name], H));
  for (let i = 0; i < N_SLOTS; i++) {
    writeFileSync(join(OUT, `project-${i + 1}-${name}.svg`), projectTile(i, projects[i], THEMES[name], H));
  }
}
console.log(`languages | ${DEMO ? '(demo)' : USER} | repos ${INCLUDE_PRIVATE ? 'públicos y privados' : 'públicos'} | ${rows.map((r) => r.name).join(', ')} | ${projects.length} proyectos | 1 + ${N_SLOTS} SVG por tema`);// languages: dos tarjetas en una sola imagen. A la izquierda tus lenguajes (barras de cuadrados que
// se cargan como una batería) y a la derecha tus proyectos destacados (4 sub-bloques con carpeta verde,
// definidos en scripts/projects.json; sus lenguajes salen solos del repo o los pones tú).
// Lee el uso real de lenguajes de tus repositorios (no forks). Con INCLUDE_PRIVATE=true cuenta también los privados.
// Uso: node scripts/languages.mjs          (necesita GITHUB_TOKEN)
//      node scripts/languages.mjs --demo   (datos de ejemplo para probar)
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const USER = process.env.GITHUB_USER || process.env.GITHUB_REPOSITORY_OWNER || 'tu-usuario';
// Para contar tus repos privados hace falta INCLUDE_PRIVATE=true y un token personal con permiso
// de lectura en el secreto LANGUAGES_TOKEN (el token automático del workflow no puede leerlos).
const TOKEN = process.env.LANGUAGES_TOKEN || process.env.GITHUB_TOKEN;
const INCLUDE_PRIVATE = process.env.INCLUDE_PRIVATE === 'true';
const OUT = process.env.OUTPUT_DIR || 'dist';
const DEMO = process.argv.includes('--demo');

// ---- configuración (edita aquí) -------------------------------------------
const MAX_ROWS = 7;                                   // cuántos lenguajes se muestran
const EXCLUDE = ['Dockerfile', 'Makefile', 'Batchfile', 'Jupyter Notebook']; // no se cuentan
const MERGE = { C: 'C / C++', 'C++': 'C / C++' };     // lenguajes que se juntan en una fila
// Lenguajes que quieres que salgan SIEMPRE, aunque GitHub no los detecte en tus repos.
// El número es el nivel de la barra respecto al lenguaje más usado (0.1 = muy poco, 1 = igual que el primero).
// Si GitHub detecta ese lenguaje con más uso del indicado, se usa el real. Borra una línea para quitarlo.
const MANUAL = { HTML: 0.5, CSS: 0.45, SQL: 0.4 };
// -----------------------------------------------------------------------------

const W = 880, GAP_CARDS = 20, CARD_W = (W - GAP_CARDS) / 2; // dos tarjetas de 430 px
const PAD = 24, ROW = 32, CELL = 16, GAP = 6, PITCH = CELL + GAP;
const SEGMENTS = 12;                                    // cuadrados por barra (la tarjeta es la mitad de ancha)
const BAR_X = CARD_W - PAD - (SEGMENTS * PITCH - GAP);  // la barra termina donde acaba la tarjeta
const HEAD = 52;
const N_SLOTS = 4;                                      // proyectos destacados: 4 sub-bloques
const BGAP = 12, BH = 106, BW = (CARD_W - 2 * PAD - BGAP) / 2; // cuadrícula 2x2
const STEP = 0.3;   // segundos entre un bloque y el siguiente (más alto = más lento)
const FLASH = 0.6;  // duración del parpadeo con el que se enciende cada bloque
const HOLD = 3;     // segundos que se queda la batería completa antes de vaciarse (de atrás hacia delante)
const DISSOLVE = 0.9; // segundos que tarda cada bloque en desvanecerse al vaciarse
const PAUSE = 1;    // segundos con todo apagado antes de volver a cargar

const THEMES = {
  dark: { card: '#0d1117', border: '#1f2630', title: '#8b949e', name: '#c9d1d9', empty: '#161b22', chip: '#161b22', chipBorder: '#2a313c', fBack: '#26a641', fFront: '#39d353', gChip: '#0e2a17', gChipBorder: '#1f6f31', gText: '#56d364',
    high: '#39d353', mid: '#26a641', low: '#006d32' },
  light: { card: '#ffffff', border: '#d0d7de', title: '#57606a', name: '#24292f', empty: '#ebedf0', chip: '#f6f8fa', chipBorder: '#d0d7de', fBack: '#216e39', fFront: '#30a14e', gChip: '#dafbe1', gChipBorder: '#4ac26b', gText: '#1a7f37',
    high: '#216e39', mid: '#30a14e', low: '#9be9a8' },
};

async function fetchLanguages() {
  const scope = INCLUDE_PRIVATE ? 'ownerAffiliations:OWNER' : 'ownerAffiliations:OWNER,privacy:PUBLIC'; // solo tus repos
  const query = `query($login:String!,$after:String){user(login:$login){
    repositories(first:100,after:$after,${scope},isFork:false){
      pageInfo{hasNextPage endCursor}
      nodes{languages(first:20,orderBy:{field:SIZE,direction:DESC}){edges{size node{name}}}}}}}`;
  const bytes = new Map();
  let after = null;
  for (let page = 0; page < 10; page++) {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `bearer ${TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'languages-card' },
      body: JSON.stringify({ query, variables: { login: USER, after } }),
    });
    const json = await res.json();
    if (!res.ok || json.errors || !json.data?.user) {
      throw new Error('Error al consultar GitHub: ' + JSON.stringify(json.errors || json.message || res.status));
    }
    const repos = json.data.user.repositories;
    for (const repo of repos.nodes) {
      for (const { size, node } of repo.languages.edges) {
        const name = MERGE[node.name] || node.name;
        if (EXCLUDE.includes(node.name)) continue;
        bytes.set(name, (bytes.get(name) || 0) + size);
      }
    }
    if (!repos.pageInfo.hasNextPage) break;
    after = repos.pageInfo.endCursor;
  }
  return bytes;
}

function demoLanguages() {
  return new Map([['Java', 520000], ['Python', 470000], ['Kotlin', 330000], ['JavaScript', 300000],
    ['SQL', 280000], ['C / C++', 250000], ['PHP', 150000], ['HTML', 90000]]);
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Lenguajes de un repo (los 3 con más código), para las etiquetas verdes de cada proyecto.
async function repoLanguages(repo) {
  const [owner, name] = String(repo || '').split('/');
  if (!owner || !name || DEMO || !TOKEN) return [];
  try {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `bearer ${TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'languages-card' },
      body: JSON.stringify({
        query: 'query($o:String!,$n:String!){repository(owner:$o,name:$n){languages(first:6,orderBy:{field:SIZE,direction:DESC}){edges{node{name}}}}}',
        variables: { o: owner, n: name },
      }),
    });
    const json = await res.json();
    const edges = json.data?.repository?.languages?.edges || [];
    return edges.map((e) => e.node.name).filter((n) => !EXCLUDE.includes(n)).slice(0, 3);
  } catch (e) {
    console.warn(`No se pudieron leer los lenguajes de ${repo}: ${e.message}`);
    return [];
  }
}

// scripts/projects.json: name, description y, para las etiquetas, "repo" (automático) o "languages" (a mano).
async function loadProjects() {
  let list;
  try {
    list = JSON.parse(readFileSync(new URL('./projects.json', import.meta.url), 'utf8'));
  } catch {
    return []; // sin projects.json se dibujan los 4 huecos vacíos
  }
  list = (Array.isArray(list) ? list : []).filter((p) => p && p.name).slice(0, N_SLOTS);
  for (const p of list) {
    p.langs = Array.isArray(p.languages) && p.languages.length ? p.languages : await repoLanguages(p.repo);
  }
  return list;
}

const cut = (str, n) => (str.length > n ? str.slice(0, n - 1).trimEnd() + '…' : str);

function wrap(text, width, maxLines) {
  const lines = []; let line = '';
  for (const w of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${w}` : w;
    if (next.length <= width) line = next;
    else { if (line) lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length >= width ? cut(last, width) : last + '…';
  }
  return lines.map((l) => cut(l, width));
}

function render(rows, projects, t) {
  const H = Math.max(HEAD + rows.length * ROW + PAD - 6, HEAD + 2 * BH + BGAP + PAD);
  const X0 = CARD_W + GAP_CARDS; // la tarjeta de proyectos empieza aquí
  const top = rows[0].bytes;
  let rects = '', labels = '';
  rows.forEach((r, ri) => {
    const ratio = r.bytes / top;
    const filled = Math.max(1, Math.round(ratio * SEGMENTS));
    const color = ratio >= 0.7 ? t.high : ratio >= 0.4 ? t.mid : t.low;
    const y = HEAD + ri * ROW;
    labels += `<text class="n" x="${PAD}" y="${y + 13}">${esc(r.name)}</text>`;
    for (let i = 0; i < SEGMENTS; i++) {
      const x = BAR_X + i * PITCH;
      rects += `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="3" fill="${t.empty}"/>`;
      if (i < filled) {
        // el grupo controla la carga (de izquierda a derecha) y el rect la descarga (de derecha a izquierda)
        const st = `animation-delay:${(0.4 + ri * 0.12).toFixed(2)}s`;
        const j = filled - 1 - i; // distancia al final de su barra
        rects += `<g class="s" style="animation-name:c${i};${st}"><rect class="s" x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="3" fill="${color}" style="animation-name:d${j};${st}"/></g>`;
      }
    }
  });

  // proyectos destacados: 4 sub-bloques en cuadrícula 2x2 (arriba izq., arriba der., abajo izq., abajo der.)
  const FOLDER_BACK = 'M2 6.5C2 5.4 2.9 4.5 4 4.5H9.2L11.5 7H20C21.1 7 22 7.9 22 9V18.5C22 19.6 21.1 20.5 20 20.5H4C2.9 20.5 2 19.6 2 18.5Z';
  const FOLDER_FRONT = 'M2 10.5C2 9.4 2.9 8.5 4 8.5H20C21.1 8.5 22 9.4 22 10.5V18.5C22 19.6 21.1 20.5 20 20.5H4C2.9 20.5 2 19.6 2 18.5Z';
  let proj = '';
  for (let i = 0; i < N_SLOTS; i++) {
    const p = projects[i];
    const bx = X0 + PAD + (i % 2) * (BW + BGAP);
    const by = HEAD + Math.floor(i / 2) * (BH + BGAP);
    const delay = (0.3 + i * 0.2).toFixed(2);
    if (!p) {
      proj += `<g class="p" style="animation-delay:${delay}s"><rect x="${bx}" y="${by}" width="${BW}" height="${BH}" rx="10" fill="none" stroke="${t.chipBorder}" stroke-dasharray="4 4"/>` +
        `<text class="pd" x="${bx + BW / 2}" y="${by + BH / 2 - 2}" text-anchor="middle">free slot</text>` +
        `<text class="pd" x="${bx + BW / 2}" y="${by + BH / 2 + 14}" text-anchor="middle">projects.json</text></g>`;
      continue;
    }
    const folder = `<g transform="translate(${bx + 12} ${by + 12}) scale(0.92)"><path d="${FOLDER_BACK}" fill="${t.fBack}"/><path d="${FOLDER_FRONT}" fill="${t.fFront}"/></g>`;
    const lines = wrap(p.description || '', 28, 2)
      .map((l, k) => `<text class="pd" x="${bx + 12}" y="${by + 54 + k * 14}">${esc(l)}</text>`).join('');
    let chips = '', cx = bx + 12;
    for (const lang of (p.langs || []).slice(0, 3)) { // lenguajes del proyecto, en verde
      const label = cut(String(lang), 12), w = Math.round(label.length * 6.1 + 14);
      if (cx + w > bx + BW - 12) break;
      chips += `<rect x="${cx}" y="${by + BH - 30}" width="${w}" height="18" rx="9" fill="${t.gChip}" stroke="${t.gChipBorder}"/>` +
        `<text class="pc" x="${cx + w / 2}" y="${by + BH - 17.5}" text-anchor="middle">${esc(label)}</text>`;
      cx += w + 6;
    }
    proj += `<g class="p" style="animation-delay:${delay}s">` +
      `<rect x="${bx}" y="${by}" width="${BW}" height="${BH}" rx="10" fill="${t.chip}" stroke="${t.chipBorder}"/>${folder}` +
      `<text class="pn" x="${bx + 40}" y="${by + 28}">${esc(cut(String(p.name), 15))}</text>${lines}${chips}</g>`;
  }

  // ciclo: carga (izq -> der) -> batería llena -> descarga (der -> izq, desvaneciéndose) -> pausa
  const maxFilled = Math.max(...rows.map((r) => Math.max(1, Math.round((r.bytes / top) * SEGMENTS))));
  const offStart = (SEGMENTS - 1) * STEP + FLASH + HOLD;
  const CYCLE = offStart + (maxFilled - 1) * STEP + DISSOLVE + PAUSE;
  const pct = (sec) => +((sec / CYCLE) * 100).toFixed(3);
  let frames = '';
  for (let i = 0; i < SEGMENTS; i++) { // carga del bloque i
    const on = i * STEP;
    frames += `@keyframes c${i}{0%,${pct(on)}%{opacity:0}${pct(on + FLASH * 0.15)}%{opacity:1}${pct(on + FLASH * 0.35)}%{opacity:.25}${pct(on + FLASH * 0.55)}%{opacity:1}${pct(on + FLASH * 0.75)}%{opacity:.5}${pct(on + FLASH)}%,100%{opacity:1}}\n`;
  }
  for (let j = 0; j < maxFilled; j++) { // descarga: el bloque a j posiciones del final de su barra
    const off = offStart + j * STEP;
    frames += `@keyframes d${j}{0%,${pct(off)}%{opacity:1}${pct(off + DISSOLVE * 0.15)}%{opacity:.55}${pct(off + DISSOLVE * 0.3)}%{opacity:1}${pct(off + DISSOLVE * 0.45)}%{opacity:.35}${pct(off + DISSOLVE * 0.6)}%{opacity:.8}${pct(off + DISSOLVE)}%,100%{opacity:0}}\n`;
  }

  const mono = "ui-monospace,SFMono-Regular,'JetBrains Mono','DejaVu Sans Mono',Consolas,monospace";
  const sans = "-apple-system,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif";
  const css = `
.n{font:16px ${mono};fill:${t.name}}
.h{font:700 12px ${sans};fill:${t.title};letter-spacing:2.4px}
.pn{font:700 13px ${mono};fill:${t.name}}
.pd{font:11px ${sans};fill:${t.title}}
.pc{font:10px ${mono};fill:${t.gText}}
.s{animation-duration:${CYCLE.toFixed(2)}s;animation-iteration-count:infinite;animation-timing-function:linear;animation-fill-mode:backwards}
.p{animation:pin .5s ease-out backwards}
@keyframes pin{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
${frames}@media (prefers-reduced-motion:reduce){.s,.p{animation:none!important}}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="languages and featured projects of ${USER}">
<title>languages and featured projects · ${USER}</title>
<style>${css}</style>
<rect x="0.5" y="0.5" width="${CARD_W - 1}" height="${H - 1}" rx="14" fill="${t.card}" stroke="${t.border}"/>
<text class="h" x="${PAD}" y="36">LANGUAGES</text>
${labels}${rects}
<rect x="${X0 + 0.5}" y="0.5" width="${CARD_W - 1}" height="${H - 1}" rx="14" fill="${t.card}" stroke="${t.border}"/>
<text class="h" x="${X0 + PAD}" y="36">FEATURED PROJECTS</text>
${proj}
</svg>`;
}

if (!DEMO && !TOKEN) { console.error('Falta GITHUB_TOKEN (o usa --demo).'); process.exit(1); }
const bytes = DEMO ? demoLanguages() : await fetchLanguages();
if (!DEMO) {
  console.log('Detectado en tus repos:', [...bytes.entries()].sort((a, b) => b[1] - a[1]).map(([n, b]) => `${n} (${b})`).join(', ') || 'nada');
}
const topBytes = Math.max(0, ...bytes.values());
for (const [name, level] of Object.entries(MANUAL)) {
  bytes.set(name, Math.max(bytes.get(name) || 0, level * topBytes));
}
const rows = [...bytes.entries()].map(([name, b]) => ({ name, bytes: b }))
  .sort((a, b) => b.bytes - a.bytes).slice(0, MAX_ROWS);
if (!rows.length) throw new Error('No se encontró ningún lenguaje en tus repositorios.');
mkdirSync(OUT, { recursive: true });
const projects = await loadProjects();
for (const name of ['dark', 'light']) writeFileSync(join(OUT, `languages-${name}.svg`), render(rows, projects, THEMES[name]));
console.log(`languages | ${DEMO ? '(demo)' : USER} | repos ${INCLUDE_PRIVATE ? 'públicos y privados' : 'públicos'} | ${rows.map((r) => r.name).join(', ')} | ${projects.length} proyectos`);
