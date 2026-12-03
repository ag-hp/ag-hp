// fireflies: tarjeta con tus commits del último año y luciérnagas parpadeantes (README de perfil).
// Uso: node scripts/fireflies.mjs          (necesita GITHUB_TOKEN)
//      node scripts/fireflies.mjs --demo   (datos aleatorios para probar)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const USER = process.env.GITHUB_USER || process.env.GITHUB_REPOSITORY_OWNER || 'tu-usuario';
const TOKEN = process.env.GITHUB_TOKEN;
const OUT = process.env.OUTPUT_DIR || 'dist';
const DEMO = process.argv.includes('--demo');

const CELL = 10, GAP = 3, PITCH = CELL + GAP;
const PAD = 28, LEFT = PAD, TOP = 52; // margen de la tarjeta y altura de la cabecera

const THEMES = {
  dark: { card: '#0d1117', border: '#1f2630', title: '#8b949e',
    levels: ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'] },
  light: { card: '#ffffff', border: '#d0d7de', title: '#57606a',
    levels: ['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'] },
};
const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };

async function fetchWeeks() {
  const query = `query($login:String!){user(login:$login){contributionsCollection{totalCommitContributions contributionCalendar{
    weeks{contributionDays{date contributionCount contributionLevel weekday}}}}}}`;
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'fireflies' },
    body: JSON.stringify({ query, variables: { login: USER } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors || !json.data?.user) {
    throw new Error('Error al consultar GitHub: ' + JSON.stringify(json.errors || json.message || res.status));
  }
  const col = json.data.user.contributionsCollection;
  const weeks = col.contributionCalendar.weeks.map((w) =>
    w.contributionDays.map((d) => ({
      date: d.date, count: d.contributionCount, weekday: d.weekday, level: LEVEL[d.contributionLevel] ?? 0,
    })));
  return { weeks, commits: col.totalCommitContributions };
}

function demoWeeks() {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const start = new Date(today); start.setUTCDate(today.getUTCDate() - today.getUTCDay() - 52 * 7);
  const weeks = [];
  for (let w = 0; w < 53; w++) {
    const days = [];
    for (let d = 0; d < 7; d++) {
      const date = new Date(start); date.setUTCDate(start.getUTCDate() + w * 7 + d);
      if (date > today) break;
      const r = rnd(); const count = r < 0.45 ? 0 : Math.floor(r * r * 14);
      days.push({ date: date.toISOString().slice(0, 10), count, weekday: d,
        level: count === 0 ? 0 : count < 3 ? 1 : count < 6 ? 2 : count < 10 ? 3 : 4 });
    }
    weeks.push(days);
  }
  return weeks;
}

const hash = (n) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };

function render(weeks, t, commits) {
  const graphW = weeks.length * PITCH - GAP;
  const W = LEFT + graphW + PAD, H = TOP + 7 * PITCH - GAP + PAD;
  let cols = '', i = 0;

  weeks.forEach((days, w) => {
    let cells = '';
    for (const d of days) {
      i++;
      let style = '', cls = 'c';
      if (d.level > 0) { // luciérnagas: TODOS los cuadros verdes se encienden y apagan
        const dur = (2 + hash(i) * 2.2).toFixed(2) + 's';   // entre 2 y 4,2 s
        const del = (hash(i + 999) * 4).toFixed(2) + 's';   // cada uno empieza en un momento distinto
        const glow = d.level < 4; // los verdes oscuros además se iluminan hasta el verde más claro
        cls += glow ? ` f l${d.level}` : ' f';
        style = glow
          ? ` style="animation-duration:${dur},${dur};animation-delay:${del},${del}"`
          : ` style="animation-duration:${dur};animation-delay:${del}"`;
      }
      cells += `<rect class="${cls}" x="${LEFT + w * PITCH}" y="${TOP + d.weekday * PITCH}" width="${CELL}" height="${CELL}" rx="2" fill="${t.levels[d.level]}"${style}/>`;
    }
    cols += `<g>${cells}</g>`;
  });

  const L = t.levels;
  const css = `
.h{font:700 12px -apple-system,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif;fill:${t.title};letter-spacing:2.4px}
.f{animation-timing-function:ease-in-out;animation-iteration-count:infinite;animation-name:fly}
.f.l1{animation-name:fly,glow1}.f.l2{animation-name:fly,glow2}.f.l3{animation-name:fly,glow3}
@keyframes fly{0%,100%{opacity:.15}45%{opacity:1}}
@keyframes glow1{0%,100%{fill:${L[1]}}45%{fill:${L[4]}}}
@keyframes glow2{0%,100%{fill:${L[2]}}45%{fill:${L[4]}}}
@keyframes glow3{0%,100%{fill:${L[3]}}45%{fill:${L[4]}}}
@media (prefers-reduced-motion:reduce){.f{animation:none!important}}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="fireflies: ${commits.toLocaleString('en-US')} commits de ${USER} en el último año">
<title>fireflies · ${commits.toLocaleString('en-US')} commits de ${USER}</title>
<style>${css}</style>
<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14" fill="${t.card}" stroke="${t.border}"/>
<text class="h" x="${PAD}" y="36">${commits.toLocaleString('en-US')} COMMITS</text>
${cols}
</svg>`;
}

if (!DEMO && !TOKEN) { console.error('Falta GITHUB_TOKEN (o usa --demo).'); process.exit(1); }
let weeks, commits;
if (DEMO) {
  weeks = demoWeeks();
  commits = weeks.flat().reduce((n, d) => n + d.count, 0);
} else {
  ({ weeks, commits } = await fetchWeeks());
}
mkdirSync(OUT, { recursive: true });
for (const name of ['dark', 'light']) {
  writeFileSync(join(OUT, `fireflies-${name}.svg`), render(weeks, THEMES[name], commits));
}
console.log(`fireflies | Usuario: ${DEMO ? '(demo)' : USER} | ${commits} commits en ${weeks.length} semanas | SVG en ${OUT}/`);
