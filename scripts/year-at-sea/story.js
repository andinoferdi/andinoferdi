// Where every lantern floats and what happens when. No three.js here: the scene and the tests both import it.
export const DURATION = 14;
export const FPS = 24;
/** The last second dissolves into the opening, so the film loops without a cut. */
export const DISSOLVE = 1.1;
/** When every day of the year is lit, and when the lanterns let go of the water. */
export const ALL_LIT = 8.3;
export const LIFT = 8.9;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const HALF = 51; // half the length of the year on the water, in metres
const ROW = 3.5; // metres between weekdays
export const LANE = 15.5; // the boat sails in front of Saturday

export const clamp = (x, low = 0, high = 1) => Math.min(high, Math.max(low, x));
export const mix = (a, b, x) => a + (b - a) * x;
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * t * (t * (t * 6 - 15) + 10);
};
/** A steady "random" number in [0, 1), so the same data always gives the same film. */
export const noise = (a, b) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** The light reaches x = -HALF at 0.7 s and +HALF just before ALL_LIT: a slow start, a steady run. */
const START = 0.7;
const RUN = ALL_LIT - 0.5 - START;
const litAt = (x) => START + RUN * Math.pow(clamp((x + HALF) / (2 * HALF)), 0.72);
const frontAt = (t) => mix(-HALF, HALF, Math.pow(clamp((t - START) / RUN), 1 / 0.72));

/** One lantern per active day. Weeks run along x, oldest first; Saturday is nearest to the boat. */
export function layout(calendar) {
  const { weeks } = calendar;
  const busiest = Math.max(1, ...weeks.flatMap((week) => week.contributionDays.map((day) => day.contributionCount)));
  const lanterns = [];
  weeks.forEach((week, w) => {
    for (const { weekday, contributionCount: count } of week.contributionDays) {
      if (count === 0) continue;
      const r = noise(w, weekday);
      const x = mix(-HALF, HALF, (w + 0.5) / weeks.length) + (noise(weekday, w + 9) - 0.5) * 0.7;
      const z = (weekday - 3) * ROW + (r - 0.5) * 1.1;
      const warmth = Math.sqrt(count / busiest);
      lanterns.push({ x, z, r, count, warmth, lit: litAt(x) + (LANE - z) * 0.012, lift: LIFT + Math.hypot(x - 40, z - LANE) * 0.008 + r * 0.6 });
    }
  });
  return lanterns;
}

export function countAt(lanterns, total, t) {
  return t >= ALL_LIT ? total : Math.min(total, lanterns.reduce((sum, lantern) => sum + (lantern.lit <= t ? lantern.count : 0), 0));
}

/** The month the light has reached, such as "Aug 2026". */
export function monthAt(calendar, t) {
  const { weeks } = calendar;
  const w = clamp(Math.floor(((frontAt(t) + HALF) / (2 * HALF)) * weeks.length), 0, weeks.length - 1);
  const [year, month] = weeks[w].contributionDays.at(-1).date.split("-");
  return `${MONTHS[Number(month) - 1]} ${year}`;
}

/** How far a lantern has risen: it lets go slowly, then climbs steadily, the busier the day the faster. */
export function riseAt(lantern, t) {
  const s = Math.max(0, t - lantern.lift);
  return (2.2 + lantern.warmth * 6.5 + lantern.r * 3.4) * (s - 0.9 * (1 - Math.exp(-s / 0.9)));
}

/** The boat runs with the light and comes to rest near the last day. */
export function boatAt(t) {
  const x = frontAt(t);
  const rest = 41;
  // Past x = 20 the boat eases off, so it settles instead of stopping.
  return x < 20 ? x - 1 : 19 + (rest - 19) * (1 - Math.exp(-(x - 20) / (rest - 19))) + smooth(ALL_LIT - 1, DURATION + 1, t) * 3;
}

const LOOK = -0.873; // 50 degrees left of north, down the length of the year
export function cameraAt(t, tall = false) {
  const boat = boatAt(t);
  const up = smooth(2.6, 9.2, t);
  const down = smooth(8.4, 13.6, t);
  const pull = tall ? 1.16 : 1;
  return {
    x: mix(boat + 10.5 * pull, mix(60, 56, down), up),
    y: mix(1.75, mix(15, 3.4, down), up),
    z: mix(LANE + 7.6 * pull, mix(44, 31, down) * (tall ? 1.08 : 1), up),
    yaw: LOOK,
    pitch: mix(0.1, mix(tall ? -0.045 : -0.09, 0.1, smooth(9.3, 12.9, t)), smooth(2.6, 8.4, t)),
    fov: tall ? 50 : 40,
  };
}
