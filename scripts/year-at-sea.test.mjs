import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchCalendar, renderSea } from "./year-at-sea.mjs";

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
const lanterns = (svg) => svg.match(/class="lantern /g)?.length ?? 0;

test("lights one lantern per active day", () => {
  const svg = renderSea(calendar(53, (i) => (i % 3 === 0 ? i + 1 : 0)), "night");
  assert.equal(lanterns(svg), 124); // 371 days, every third from day 0: ceil(371 / 3)
});

test("a year without contributions is still a sea, with no broken numbers", () => {
  const svg = renderSea(calendar(53, () => 0), "night");
  assert.equal(lanterns(svg), 0);
  assert.match(svg, /<svg/);
  assert.doesNotMatch(svg, /NaN|Infinity|undefined/);
});

test("54 weeks stay inside the picture", () => {
  const svg = renderSea(calendar(54, () => 1), "evening");
  const xs = [...svg.matchAll(/class="lantern [^"]*" transform="translate\(([-\d.]+) /g)].map((m) => Number(m[1]));
  assert.equal(xs.length, 378);
  assert.ok(Math.min(...xs) > 0 && Math.max(...xs) < 1664);
});

test("shows the total with a thousands separator", () => {
  const data = { ...calendar(53, () => 1), totalContributions: 2035 };
  assert.match(renderSea(data, "night"), />2,035</);
});

test("is self-contained: GitHub shows it through <img>, where outside files and scripts do not load", () => {
  for (const theme of ["night", "evening"]) {
    const svg = renderSea(calendar(53, (i) => i % 9), theme).replace("http://www.w3.org/2000/svg", "");
    assert.doesNotMatch(svg, /https?:|<script|<foreignObject|@import/);
    assert.match(svg, /prefers-reduced-motion/);
  }
});

test("rejects an unknown theme", () => {
  assert.throws(() => renderSea(calendar(1, () => 1), "noon"), /unknown theme: noon/);
});

test("rejects when GitHub answers with an error, so the last good image stays", async () => {
  const answer = (status, body) => async () => new Response(JSON.stringify(body), { status });
  await assert.rejects(fetchCalendar("x", "t", answer(502, {})), /GitHub answered 502/);
  await assert.rejects(fetchCalendar("x", "t", answer(200, { errors: [{ message: "Bad" }] })), /Bad/);
  await assert.rejects(fetchCalendar("x", "t", answer(200, { data: { user: null } })), /no such user: x/);
});
