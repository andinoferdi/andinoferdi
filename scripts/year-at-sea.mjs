// Films the last twelve months of GitHub contributions as lanterns on the sea of Night Crossing.
// GITHUB_TOKEN=... node scripts/year-at-sea.mjs <login> <output folder> [night|evening] [wide|tall]
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, rename } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DURATION, FPS } from "./year-at-sea/story.js";

const FILM = fileURLToPath(new URL("./year-at-sea/", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".woff2": "font/woff2" };
export const THEMES = ["night", "evening"];
export const SHAPES = ["wide", "tall"];
/** The moment shown when motion is off: the lanterns in the air, the count complete. */
export const STILL_AT = 12.4;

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

/** Serves the film's page, three.js and the calendar to Chrome, on this machine only. */
async function serve(calendar) {
  const three = join(dirname(createRequire(import.meta.url).resolve("three")), "..");
  const server = createServer(async (request, response) => {
    const path = decodeURIComponent(new URL(request.url, "http://film").pathname);
    try {
      const [root, name] = path.startsWith("/three/") ? [three, path.slice(7)] : [FILM, path === "/" ? "index.html" : path.slice(1)];
      const file = normalize(join(root, name));
      if (!file.startsWith(normalize(root + sep))) throw new Error("outside the film");
      const body = path === "/calendar.json" ? JSON.stringify(calendar) : await readFile(file);
      response.writeHead(200, { "Content-Type": TYPES[extname(path)] ?? "text/html" }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  return server;
}

/** Opens the film in Chrome and returns `frame(t)`, which gives the picture at `t` seconds as JPEG bytes. */
export async function openFilm(calendar, theme, shape, { gpu = false } = {}) {
  if (!THEMES.includes(theme)) throw new Error(`unknown theme: ${theme}`);
  if (!SHAPES.includes(shape)) throw new Error(`unknown shape: ${shape}`);
  const { chromium } = createRequire(import.meta.url)("playwright-core");
  const server = await serve(calendar);
  // GitHub's machines have no graphics card, so Chrome draws WebGL on the processor.
  const args = gpu ? ["--enable-gpu", "--ignore-gpu-blocklist"] : ["--use-gl=angle", "--use-angle=swiftshader-webgl", "--enable-unsafe-swiftshader"];
  const browser = await chromium.launch({ channel: "chrome", args });
  const close = async () => {
    await browser.close();
    server.close();
  };
  try {
    const page = await browser.newPage();
    const problems = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => message.type() === "error" && !message.location().url.endsWith("/favicon.ico") && problems.push(message.text()));
    await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}&shape=${shape}`);
    await page.waitForFunction("window.ready", null, { timeout: 60_000 }).catch((error) => {
      throw new Error(problems.join("\n") || error.message);
    });
    const frame = async (t) => {
      const url = await page.evaluate((at) => window.drawFrame(at), t);
      if (problems.length) throw new Error(problems.join("\n"));
      return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
    };
    return { frame, close };
  } catch (error) {
    await close();
    throw error;
  }
}

function ffmpeg(args) {
  const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: ["pipe", "inherit", "inherit"], env: { ...process.env, SVT_LOG: "1" } });
  child.stdin.on("error", () => {}); // a broken pipe: the exit code tells what went wrong
  const done = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ended with ${code}`))));
  });
  done.catch(() => {});
  return { stdin: child.stdin, done };
}

const BT709 = "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p10le";
const COLOR = ["-color_primaries", "bt709", "-color_trc", "iec61966-2-1", "-colorspace", "bt709", "-color_range", "tv"];

export async function film(calendar, folder, theme, shape, { gpu, crf = 30, log = console.log } = {}) {
  await mkdir(folder, { recursive: true });
  const name = join(folder, `year-at-sea-${theme}${shape === "tall" ? "-mobile" : ""}`);
  const { frame, close } = await openFilm(calendar, theme, shape, { gpu });
  try {
    if (shape === "wide") {
      const still = ffmpeg(["-f", "mjpeg", "-i", "-", "-c:v", "libwebp", "-quality", "86", `${name}-still.webp`]);
      still.stdin.end(await frame(STILL_AT));
      await still.done;
    }
    const total = Math.round(DURATION * FPS);
    const encoder = ffmpeg(["-f", "mjpeg", "-framerate", String(FPS), "-i", "-", "-vf", BT709, ...COLOR, "-c:v", "libsvtav1", "-preset", "4", "-crf", String(crf), "-g", String(total), "-loop", "0", `${name}.part.avif`]);
    const began = Date.now();
    for (let i = 0; i < total; i++) {
      if (!encoder.stdin.write(await frame(i / FPS))) await Promise.race([once(encoder.stdin, "drain"), encoder.done]);
      if (i % 48 === 47) log(`${theme} ${shape}: ${i + 1}/${total} frames, ${Math.round((Date.now() - began) / (i + 1))} ms each`);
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
  for (const t of theme ? [theme] : THEMES) for (const s of shape ? [shape] : SHAPES) await film(calendar, folder, t, s, { gpu: process.env.FILM_GPU === "1" });
  console.log(`${calendar.totalContributions} contributions filmed to ${folder}`);
}
