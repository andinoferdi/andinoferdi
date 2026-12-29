// Draws the last twelve months of GitHub contributions as lanterns on the sea of Night Crossing.
// GITHUB_TOKEN=... node scripts/year-at-sea.mjs <login> <output folder>
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const WIDTH = 1664;
const HEIGHT = 560;
const HORIZON = 176;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const THEMES = {
  night: {
    sky: ["#050f16", "#0d2835", "#255466"],
    sea: ["#1d4656", "#0a1f2a", "#04090d"],
    land: "#071720",
    light: "#e6f1f4",
    lightAt: [1236, 74, 24],
    glint: "#cfe4ec",
    idle: "#8fb3c4",
    sail: ["#f4f2ee", "#cbc6bb", "#e6e2d9", "#b7b1a5"],
  },
  evening: {
    sky: ["#c8742c", "#e58b3c", "#d9694a"],
    sea: ["#a5523f", "#2b3a49", "#0a1a24"],
    land: "#5b2f2b",
    light: "#ffe9b8",
    lightAt: [1236, 142, 34],
    glint: "#ffcf94",
    idle: "#f0b98e",
    sail: ["#fbf6ec", "#dccbb4", "#efe5d4", "#c3ab92"],
  },
};

const round = (value) => Math.round(value * 10) / 10;
/** A steady "random" number in [-1, 1], so the sea looks the same on every run with the same data. */
const jitter = (a, b) => ((a * 53 + b * 97 + a * b * 7) % 21) / 10 - 1;
const stops = (colors) => colors.map((color, i) => `<stop offset="${i / (colors.length - 1)}" stop-color="${color}"/>`).join("");

export function renderSea(calendar, themeName) {
  const theme = THEMES[themeName];
  if (!theme) throw new Error(`unknown theme: ${themeName}`);

  const { weeks } = calendar;
  const busiest = Math.max(1, ...weeks.flatMap((week) => week.contributionDays.map((day) => day.contributionCount)));
  // Weeks run left to right, oldest first. Weekdays run from the horizon (Sunday) to the shore (Saturday).
  const place = (week, weekday) => {
    const depth = (weekday + 0.6) / 7;
    const spread = 590 + depth * 190;
    return {
      x: round(WIDTH / 2 + (((week + 0.5) / weeks.length) * 2 - 1) * spread + jitter(week, weekday) * 4),
      y: round(HORIZON + 24 + depth ** 1.35 * 268 + jitter(weekday, week) * 4),
      scale: 0.5 + depth * 0.72,
    };
  };

  const lanterns = [];
  for (let weekday = 0; weekday < 7; weekday++) {
    weeks.forEach((week, w) => {
      const day = week.contributionDays.find((entry) => entry.weekday === weekday);
      if (!day) return;
      const { x, y, scale } = place(w, weekday);
      if (day.contributionCount === 0) {
        lanterns.push(`<ellipse cx="${x}" cy="${y}" rx="${round(3.4 * scale)}" ry="1" fill="${theme.idle}" opacity=".2"/>`);
        return;
      }
      const warmth = Math.sqrt(day.contributionCount / busiest);
      const size = Math.round(scale * (0.8 + warmth * 1.25) * 100) / 100;
      lanterns.push(
        `<g class="lantern l${(w * 3 + weekday) % 5}" transform="translate(${x} ${y}) scale(${size})">` +
          `<circle r="16" fill="url(#glow)" opacity="${round(0.4 + warmth * 0.6)}"/>` +
          `<path d="M-3.2 5h6.4l-1 ${round(9 + warmth * 18)}h-4.4z" fill="url(#trail)" opacity="${round(0.35 + warmth * 0.5)}"/>` +
          `<path d="M-3.8 4.6l1-9.6h5.6l1 9.6z" fill="${warmth > 0.5 ? "#fff1c9" : "#f8cb70"}"/></g>`,
      );
    });
  }

  const [lightX, lightY, lightR] = theme.lightAt;
  const glints = Array.from({ length: 30 }, (_, i) => {
    const depth = (i + 0.5) / 30;
    const width = 14 + depth * 46 + jitter(i, 3) * 10;
    const x = lightX + jitter(i, 11) * (16 + depth * 62) - width / 2;
    return `<rect class="glint l${i % 5}" x="${round(x)}" y="${round(HORIZON + 5 + depth ** 1.3 * 322)}" width="${round(width)}" height="${round(1.4 + depth * 1.8)}" rx="1.5"/>`;
  }).join("");

  const months = weeks
    .map((week, w) => ({ w, month: Number(week.contributionDays[0].date.slice(5, 7)) - 1 }))
    .filter(({ month }, i, all) => i > 0 && month !== all[i - 1].month)
    .map(({ w, month }) => `<text class="month" x="${place(w, 6).x}" y="${HEIGHT - 26}" text-anchor="middle">${MONTHS[month]}</text>`)
    .join("");

  const total = calendar.totalContributions.toLocaleString("en-US");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" role="img" aria-labelledby="t">
<title id="t">${total} contributions in the last 12 months, drawn as lanterns on the sea</title>
<defs>
<linearGradient id="sky" x2="0" y2="1">${stops(theme.sky)}</linearGradient>
<linearGradient id="sea" x2="0" y2="1">${stops(theme.sea)}</linearGradient>
<radialGradient id="halo"><stop offset="0" stop-color="${theme.light}" stop-opacity=".5"/><stop offset=".4" stop-color="${theme.light}" stop-opacity=".15"/><stop offset=".7" stop-color="${theme.light}" stop-opacity=".04"/><stop offset="1" stop-color="${theme.light}" stop-opacity="0"/></radialGradient>
<radialGradient id="glow"><stop offset="0" stop-color="#ffd27a" stop-opacity=".95"/><stop offset=".35" stop-color="#ff9f40" stop-opacity=".34"/><stop offset="1" stop-color="#ff8a2a" stop-opacity="0"/></radialGradient>
<linearGradient id="trail" x2="0" y2="1"><stop offset="0" stop-color="#ffcb70"/><stop offset="1" stop-color="#ffcb70" stop-opacity="0"/></linearGradient>
<clipPath id="card"><rect width="${WIDTH}" height="${HEIGHT}" rx="14"/></clipPath>
<clipPath id="air"><rect width="${WIDTH}" height="${HORIZON}"/></clipPath>
</defs>
<style>
text{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:22px;fill:#f4f2ee;opacity:.72}
.total{font:700 60px "Segoe UI",system-ui,-apple-system,Helvetica,Arial,sans-serif;opacity:1}.unit{font-size:25px;opacity:.88}
.glint{fill:${theme.glint};opacity:.3;animation:twinkle 5s ease-in-out infinite}.lantern{animation:flicker 5s ease-in-out infinite}
.l1{animation-delay:-1.1s;animation-duration:6.3s}.l2{animation-delay:-2.3s;animation-duration:4.4s}.l3{animation-delay:-3.2s;animation-duration:7.1s}.l4{animation-delay:-.6s;animation-duration:5.6s}
.boat{animation:sail 90s linear -22s infinite}.hull{animation:rock 5s ease-in-out infinite}
@keyframes flicker{50%{opacity:.62}}@keyframes twinkle{50%{opacity:.08}}
@keyframes sail{from{transform:translate(-90px,404px)}to{transform:translate(${WIDTH + 90}px,404px)}}
@keyframes rock{0%,100%{transform:rotate(-2.5deg)}50%{transform:rotate(2.5deg) translateY(3px)}}
@media (prefers-reduced-motion:reduce){.lantern,.glint,.hull{animation:none}.boat{animation:none;transform:translate(420px,404px)}}
/* Inside an image this measures the image itself: on a phone the month labels would be too small to read. */
@media (max-width:500px){.month{display:none}.total{font-size:96px}.unit{font-size:50px;transform:translateY(24px)}}
</style>
<g clip-path="url(#card)">
<rect width="${WIDTH}" height="${HORIZON}" fill="url(#sky)"/>
<g clip-path="url(#air)"><circle cx="${lightX}" cy="${lightY}" r="150" fill="url(#halo)"/><circle cx="${lightX}" cy="${lightY}" r="${lightR}" fill="${theme.light}"/></g>
<path d="M560 ${HORIZON}c60-4 88-30 132-32s60 18 104 20 52-10 92-8 60 16 104 20zM1664 ${HORIZON - 58}c-40-22-58-34-84-34s-52 40-104 58-86 20-150 34h338z" fill="${theme.land}"/>
<rect y="${HORIZON}" width="${WIDTH}" height="${HEIGHT - HORIZON}" fill="url(#sea)"/>
${glints}
<text class="total" x="60" y="92">${total}</text><text class="unit" x="62" y="132">contributions in 12 months</text>
${lanterns.join("\n")}
${months}
<g class="boat"><g class="hull"><circle cx="15" cy="-52" r="34" fill="url(#glow)"/><path d="M-6-88 27-6-36-6z" fill="${theme.sail[0]}"/><path d="M-6-88 27-6-1-6z" fill="${theme.sail[1]}"/><path d="M-24-34h31M-31-20h45" stroke="#7d97b5" stroke-opacity=".5"/><path d="M-66-18-36-6H27l33-12L34 22h-70z" fill="${theme.sail[2]}"/><path d="M-1-6h28l33-12L34 22H7z" fill="${theme.sail[3]}"/></g></g>
</g>
</svg>
`;
}

const QUERY = `query($login: String!) { user(login: $login) { contributionsCollection { contributionCalendar {
  totalContributions weeks { contributionDays { date weekday contributionCount } } } } } }`;

export async function fetchCalendar(login, token, request = fetch) {
  const response = await request("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "User-Agent": "year-at-sea" },
    body: JSON.stringify({ query: QUERY, variables: { login } }),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const { data, errors } = await response.json();
  if (errors?.length) throw new Error(errors.map((error) => error.message).join("; "));
  if (!data?.user) throw new Error(`no such user: ${login}`);
  return data.user.contributionsCollection.contributionCalendar;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [login, folder] = process.argv.slice(2);
  if (!login || !folder || !process.env.GITHUB_TOKEN) {
    console.error("usage: GITHUB_TOKEN=... node scripts/year-at-sea.mjs <login> <output folder>");
    process.exit(2);
  }
  const calendar = await fetchCalendar(login, process.env.GITHUB_TOKEN);
  await mkdir(folder, { recursive: true });
  for (const theme of Object.keys(THEMES)) await writeFile(join(folder, `year-at-sea-${theme}.svg`), renderSea(calendar, theme));
  console.log(`${calendar.totalContributions} contributions drawn to ${folder}`);
}
