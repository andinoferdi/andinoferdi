// Lays tonight's contribution count over the film of the sea, which Blender rendered beforehand (year-at-sea/shoot.mjs).
// GITHUB_TOKEN=... node scripts/year-at-sea.mjs <login> <output folder> [night|evening] [wide|tall]
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, rename } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ALL_LIT, DISSOLVE, DURATION, FPS, LIFT, clamp, countAt, layout, monthAt, smooth } from "./year-at-sea/story.js";

const HOME = fileURLToPath(new URL("./year-at-sea/", import.meta.url));
export const THEMES = ["night", "evening"];
export const SHAPES = ["wide", "tall"];
export const SIZES = { wide: [1664, 700], tall: [900, 820] };
/** The moment shown when motion is off: the lanterns in the air, the count complete. */
export const STILL_AT = 11.2;
/** GitHub's page behind the rounded corners, and the shade that keeps the words readable on the sky. */
const PAGE = { night: ["#0d1117", "rgba(2, 8, 14, 0.10)"], evening: ["#ffffff", "rgba(38, 14, 34, 0.34)"] };

export const nameOf = (theme, shape) => `${theme}${shape === "tall" ? "-mobile" : ""}`;
export const plateOf = (theme, shape) => join(HOME, "plates", `${nameOf(theme, shape)}.mp4`);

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

/** What is written at `t` seconds. During the dissolve the full count leaves before the next 0 arrives. */
export function wordsAt(calendar, lanterns, t) {
  const total = calendar.totalContributions;
  const x = clamp((t - (DURATION - DISSOLVE)) / DISSOLVE);
  const again = x > 0.5;
  const at = again ? t - DURATION : t;
  return {
    count: countAt(lanterns, total, at).toLocaleString("en-US"),
    month: monthAt(calendar, at),
    ink: Number((again ? smooth(0.5, 1, x) : 1 - smooth(0, 0.5, x)).toFixed(3)),
    monthInk: Number((again ? 1 : 1 - smooth(ALL_LIT + 0.3, LIFT + 0.3, at)).toFixed(3)),
  };
}

/** Runs in Chrome: draws the words and the rounded corners on glass, and returns them as a PNG. */
function drawWords({ width, height, page, shade, tall, count, month, ink, monthInk }) {
  const glass = document.createElement("canvas");
  [glass.width, glass.height] = [width, height];
  const pen = glass.getContext("2d");
  const [left, top, big, small] = tall ? [52, 128, 116, 29] : [60, 112, 84, 25];
  const reach = big * 5.2;
  const dark = pen.createRadialGradient(0, 0, 0, 0, 0, reach);
  for (const [at, part] of [[0, 1], [0.35, 0.82], [0.7, 0.3], [1, 0]]) dark.addColorStop(at, shade.replace(/[\d.]+\)$/, (alpha) => `${alpha.slice(0, -1) * part})`));
  pen.save();
  pen.translate(left + big, top - big * 0.1);
  pen.scale(1.5, 0.75);
  pen.fillStyle = dark;
  pen.fillRect(-reach, -reach, reach * 2, reach * 2);
  pen.restore();
  pen.fillStyle = "#f7f4ee";
  pen.shadowColor = "rgba(24, 9, 6, 0.62)";
  const write = (text, y, font, alpha) => {
    pen.globalAlpha = alpha * ink;
    pen.font = font;
    // A wide shadow, then tight ones: lanterns fly behind the words.
    for (const blur of [26, 9, 4]) {
      pen.shadowBlur = blur;
      pen.fillText(text, left, y);
    }
  };
  write(count, top, `700 ${big}px Archivo`, 1);
  write("contributions in 12 months", top + small * 1.75, `500 ${small}px "Geist Mono"`, 0.92);
  write(month, top + small * 3.3, `500 ${small}px "Geist Mono"`, 0.74 * monthInk);
  pen.globalAlpha = 1;
  pen.shadowColor = "transparent";
  pen.fillStyle = page;
  pen.beginPath();
  pen.rect(0, 0, width, height);
  pen.roundRect(0, 0, width, height, 14);
  pen.fill("evenodd");
  return glass.toDataURL("image/png");
}

/** Opens Chrome with the two typefaces and returns `draw(t)`, which gives the words at `t` seconds as PNG bytes. */
async function openWords(calendar, theme, shape) {
  const { chromium } = createRequire(import.meta.url)("playwright-core");
  const lanterns = layout(calendar);
  const [archivo, geist] = await Promise.all(["archivo", "geist-mono"].map((name) => readFile(join(HOME, "fonts", `${name}-latin.woff2`), "base64")));
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const tab = await browser.newPage();
    await tab.setContent(`<style>
      @font-face { font-family: Archivo; font-weight: 100 900; font-stretch: 62% 125%; src: url(data:font/woff2;base64,${archivo}) }
      @font-face { font-family: "Geist Mono"; font-weight: 100 900; src: url(data:font/woff2;base64,${geist}) }</style>`);
    const loaded = await tab.evaluate(async () => (await Promise.all([document.fonts.load("700 60px Archivo"), document.fonts.load('500 24px "Geist Mono"')])).flat().length);
    if (loaded !== 2) throw new Error("a typeface did not load");
    const [width, height] = SIZES[shape];
    const [page, shade] = PAGE[theme];
    let last = "";
    let picture;
    const draw = async (t) => {
      const words = wordsAt(calendar, lanterns, t);
      if (JSON.stringify(words) !== last) {
        last = JSON.stringify(words);
        const url = await tab.evaluate(drawWords, { width, height, page, shade, tall: shape === "tall", ...words });
        picture = Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
      }
      return picture;
    };
    return { draw, close: () => browser.close() };
  } catch (error) {
    await browser.close();
    throw error;
  }
}

export function ffmpeg(args) {
  const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-xerror", "-y", ...args], { stdio: ["pipe", "inherit", "inherit"], env: { ...process.env, SVT_LOG: "1" } });
  child.stdin.on("error", () => {}); // a broken pipe: the exit code tells what went wrong
  const done = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ended with ${code}`))));
  });
  done.catch(() => {});
  return { stdin: child.stdin, done };
}

/** What every picture becomes before it is encoded: 10-bit video in the web's usual colours. */
export const BT709 = "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p10le";
export const COLOR = ["-color_primaries", "bt709", "-color_trc", "iec61966-2-1", "-colorspace", "bt709", "-color_range", "tv"];

const GLASS = "[1:v]scale=out_color_matrix=bt709:out_range=tv,format=yuva420p10le[words];[0:v][words]overlay=format=yuv420p10";

export async function film(calendar, folder, theme, shape, { crf = 25 } = {}) {
  if (!THEMES.includes(theme)) throw new Error(`unknown theme: ${theme}`);
  if (!SHAPES.includes(shape)) throw new Error(`unknown shape: ${shape}`);
  await mkdir(folder, { recursive: true });
  const name = join(folder, `year-at-sea-${nameOf(theme, shape)}`);
  const plate = plateOf(theme, shape);
  const { draw, close } = await openWords(calendar, theme, shape);
  try {
    if (shape === "wide") {
      const still = ffmpeg(["-ss", String(STILL_AT), "-i", plate, "-f", "image2pipe", "-c:v", "png", "-i", "-", "-filter_complex", GLASS, "-frames:v", "1", "-c:v", "libwebp", "-quality", "88", `${name}-still.webp`]);
      still.stdin.end(await draw(STILL_AT));
      await still.done;
    }
    const total = DURATION * FPS;
    const encoder = ffmpeg(["-i", plate, "-f", "image2pipe", "-c:v", "png", "-framerate", String(FPS), "-i", "-", "-filter_complex", GLASS, ...COLOR, "-frames:v", String(total),
      "-c:v", "libsvtav1", "-preset", "4", "-crf", String(crf), "-g", String(total), "-loop", "0", `${name}.part.avif`]);
    for (let i = 0; i < total; i++) {
      if (!encoder.stdin.write(await draw(i / FPS))) await Promise.race([once(encoder.stdin, "drain"), encoder.done]);
    }
    encoder.stdin.end();
    await encoder.done;
    await rename(`${name}.part.avif`, `${name}.avif`);
  } finally {
    await close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [login, folder, theme, shape] = process.argv.slice(2);
  if (!login || !folder || !process.env.GITHUB_TOKEN) {
    console.error("usage: GITHUB_TOKEN=... node scripts/year-at-sea.mjs <login> <output folder> [night|evening] [wide|tall]");
    process.exit(2);
  }
  const calendar = await fetchCalendar(login, process.env.GITHUB_TOKEN);
  for (const t of theme ? [theme] : THEMES) for (const s of shape ? [shape] : SHAPES) await film(calendar, folder, t, s);
  console.log(`${calendar.totalContributions} contributions filmed to ${folder}`);
}
