import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchCalendar, openFilm, STILL_AT } from "./year-at-sea.mjs";
import { ALL_LIT, DISSOLVE, DURATION, FPS, boatAt, cameraAt, countAt, layout, monthAt, riseAt } from "./year-at-sea/story.js";

/** `weeks` full weeks from Sunday 2026-01-04; `count(i)` gives day i its contributions. */
function calendar(weeks, count) {
  let i = 0;
  const list = Array.from({ length: weeks }, () => ({
    contributionDays: Array.from({ length: 7 }, (_, weekday) => {
      const date = new Date(Date.UTC(2026, 0, 4 + i)).toISOString().slice(0, 10);
      return { date, weekday, contributionCount: count(i++) };
    }),
  }));
  const total = list.flatMap((w) => w.contributionDays).reduce((sum, d) => sum + d.contributionCount, 0);
  return { totalContributions: total, weeks: list };
}
const frames = Array.from({ length: DURATION * FPS + 1 }, (_, i) => i / FPS);

test("floats one lantern per active day", () => {
  assert.equal(layout(calendar(53, (i) => (i % 3 === 0 ? i + 1 : 0))).length, 124); // ceil(371 / 3)
});

test("a year without contributions is still a film, with the count at 0", () => {
  const empty = calendar(53, () => 0);
  assert.deepEqual(layout(empty), []);
  for (const t of frames) assert.equal(countAt([], 0, t), 0);
});

test("the count starts at 0, never falls and is the real total once every day is lit", () => {
  for (const weeks of [53, 54]) {
    const year = calendar(weeks, (i) => (i * 7) % 23);
    const lanterns = layout(year);
    const counts = frames.map((t) => countAt(lanterns, year.totalContributions, t));
    assert.equal(counts[0], 0);
    counts.forEach((count, i) => i && assert.ok(count >= counts[i - 1], `falls at ${frames[i]} s`));
    assert.ok(lanterns.every((lantern) => lantern.lit < ALL_LIT));
    assert.equal(counts[Math.ceil(ALL_LIT * FPS)], year.totalContributions);
  }
});

test("the count ends on GitHub's own total even when the days add up to less", () => {
  const year = { ...calendar(53, () => 1), totalContributions: 2041 };
  assert.equal(countAt(layout(year), 2041, STILL_AT), 2041);
});

test("lanterns light in the order of the year, and the month follows them", () => {
  const year = calendar(52, () => 1);
  const mean = (list) => list.reduce((sum, lantern) => sum + lantern.lit, 0) / list.length;
  const lanterns = layout(year);
  assert.ok(mean(lanterns.slice(0, 70)) < mean(lanterns.slice(150, 220)));
  assert.ok(mean(lanterns.slice(150, 220)) < mean(lanterns.slice(-70)));
  assert.equal(monthAt(year, 0), "Jan 2026");
  assert.equal(monthAt(year, ALL_LIT), "Jan 2027"); // the last of 52 weeks from 4 January ends on 2 January
});

test("every lantern floats until the lift and is in the air before the dissolve, busier days higher", () => {
  const lanterns = layout(calendar(54, (i) => (i % 2 ? 1 : 30)));
  for (const lantern of lanterns) {
    assert.equal(riseAt(lantern, ALL_LIT), 0);
    assert.ok(riseAt(lantern, DURATION - DISSOLVE) > 1);
  }
  const place = { lift: 9, r: 0.5 };
  assert.ok(riseAt({ ...place, warmth: 1 }, 12) > riseAt({ ...place, warmth: 0.2 }, 12));
});

test("the film ends looking the way it begins, so it can loop, and nothing jumps on the way", () => {
  for (const tall of [false, true]) {
    const [first, last] = [cameraAt(0, tall), cameraAt(DURATION, tall)];
    for (const key of ["yaw", "pitch", "fov"]) assert.ok(Math.abs(first[key] - last[key]) < 1e-6, key);
    for (let i = 1; i < frames.length; i++) {
      const [a, b] = [cameraAt(frames[i - 1], tall), cameraAt(frames[i], tall)];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1.5, `camera jumps at ${frames[i]} s`);
      const step = boatAt(frames[i]) - boatAt(frames[i - 1]);
      assert.ok(step >= 0 && step < 1, `boat jumps at ${frames[i]} s`);
    }
  }
});

test("rejects an unknown theme or shape before it opens a browser", async () => {
  await assert.rejects(openFilm(calendar(1, () => 1), "noon", "wide"), /unknown theme: noon/);
  await assert.rejects(openFilm(calendar(1, () => 1), "night", "round"), /unknown shape: round/);
});

test("rejects when GitHub answers with an error, so the last good film stays", async () => {
  const answer = (status, body) => async () => new Response(JSON.stringify(body), { status });
  await assert.rejects(fetchCalendar("x", "t", answer(502, {})), /GitHub answered 502/);
  await assert.rejects(fetchCalendar("x", "t", answer(200, { errors: [{ message: "Bad" }] })), /Bad/);
  await assert.rejects(fetchCalendar("x", "t", answer(200, { data: { user: null } })), /no such user: x/);
});
