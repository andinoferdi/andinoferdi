// Films the sea in Blender for the calendar of today, on a computer with a graphics card. Takes about two hours.
// GITHUB_TOKEN=... node scripts/year-at-sea/shoot.mjs <login> [night|evening] [wide|tall]
// Frames are kept in dist/frames: run it again to carry on after a stop, or delete that folder to start over.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BT709, COLOR, SHAPES, THEMES, fetchCalendar, ffmpeg, nameOf, plateOf } from "../year-at-sea.mjs";
import { DURATION, FPS, storyboard } from "./story.js";

const BLENDER = process.env.BLENDER ?? (process.platform === "win32" ? "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" : "blender");
const FRAMES = fileURLToPath(new URL("../../dist/frames/", import.meta.url));

const [login, theme, shape] = process.argv.slice(2);
if (!login) {
  console.error("usage: GITHUB_TOKEN=... node scripts/year-at-sea/shoot.mjs <login> [night|evening] [wide|tall]");
  process.exit(2);
}
await mkdir(FRAMES, { recursive: true });
const saved = join(FRAMES, "calendar.json");
if (!existsSync(saved)) await writeFile(saved, JSON.stringify(await fetchCalendar(login, process.env.GITHUB_TOKEN)));
const calendar = JSON.parse(await readFile(saved, "utf8"));

for (const s of shape ? [shape] : SHAPES) {
  const story = storyboard(calendar, s === "tall");
  const board = join(FRAMES, `${s}.json`);
  await writeFile(board, JSON.stringify(story));
  for (const t of theme ? [theme] : THEMES) {
    const folder = join(FRAMES, nameOf(t, s));
    const blender = spawn(BLENDER, ["-b", "--factory-startup", "--python-exit-code", "1", "-P", fileURLToPath(new URL("sea.py", import.meta.url)), "--", board, t, s, folder], { stdio: ["ignore", "inherit", "inherit"] });
    const [code] = await once(blender, "close");
    if (code !== 0) throw new Error(`Blender ended with ${code}`);

    // The run-up before the first second fades in over the last one, so the film loops.
    const film = ["-framerate", String(FPS), "-start_number"];
    const plate = plateOf(t, s);
    await mkdir(join(plate, ".."), { recursive: true });
    const encoder = ffmpeg([...film, String(story.lead), "-i", join(folder, "%04d.png"), ...film, "0", "-t", String(story.lead / FPS), "-i", join(folder, "%04d.png"),
      "-filter_complex", `[0:v][1:v]xfade=transition=fade:duration=${story.lead / FPS}:offset=${DURATION - story.lead / FPS},${BT709}`, ...COLOR,
      "-c:v", "libsvtav1", "-preset", "3", "-crf", "17", `${plate}.part.mp4`]);
    encoder.stdin.end();
    await encoder.done;
    await rename(`${plate}.part.mp4`, plate);
    console.log(`${plate} is ready`);
  }
}
