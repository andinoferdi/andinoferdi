// Where every lantern floats and what happens when. Blender films this story on Andino's laptop, and
// every night GitHub counts by it, so both use these numbers. Metres and seconds; x is to the right,
// y runs toward the moon, z is up.
export const DURATION = 15;
export const FPS = 24;
/** The last second dissolves into the opening, so the film loops without a cut. */
export const DISSOLVE = 1.1;
/** When every day of the year is lit, and when the lanterns let go of the water. */
export const ALL_LIT = 7.3;
export const LIFT = 8.5;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The first day of the year floats near the horizon, today floats round the boat. */
const NEAR = -2.5;
const FAR = 112;
/** Open water left for the boat, on each side of it. */
const LANE = 1.9;
const GAP = 1.25; // no two lanterns float closer than this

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

/** The light sets out from the horizon at START and reaches the boat just before ALL_LIT, faster and faster. */
const START = 1;
const RUN = ALL_LIT - 0.45 - START;
const EASE = 0.7;
const litAt = (year) => START + RUN * Math.pow(year, EASE);
const yearAt = (t) => Math.pow(clamp((t - START) / RUN), 1 / EASE);

/** One lantern per active day: weeks come toward the lens, weekdays lie side by side with a lane between them. */
export function layout(calendar) {
  const { weeks } = calendar;
  const busiest = Math.max(1, ...weeks.flatMap((week) => week.contributionDays.map((day) => day.contributionCount)));
  const lanterns = [];
  weeks.forEach((week, w) => {
    for (const { weekday, contributionCount: count } of week.contributionDays) {
      if (count === 0) continue;
      const r = noise(w, weekday);
      const r2 = noise(weekday, w + 9);
      const year = (w + 0.5) / weeks.length;
      const y = mix(NEAR, FAR, Math.pow(1 - year, 1.3)) + (r2 - 0.5) * 3;
      const side = weekday === 3 ? (w % 2 ? 1 : -1) : Math.sign(weekday - 3);
      const x = side * (LANE + Math.abs(weekday - 3) * 3.1 + r * 2.4) * (1 + Math.max(0, y) * 0.011);
      lanterns.push({ x, y, side, r, r2, count, warmth: Math.sqrt(count / busiest), lit: litAt(year) + r2 * 0.22, lift: LIFT + r * 1.5 + Math.max(0, y) * 0.006 });
    }
  });
  // Lanterns that touch push each other apart, but never into the boat's lane.
  for (let round = 0; round < 40; round++) {
    for (let i = 0; i < lanterns.length; i++) {
      for (let j = i + 1; j < lanterns.length; j++) {
        const [a, b] = [lanterns[i], lanterns[j]];
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        const apart = Math.hypot(dx, dy) || 0.01;
        if (apart >= GAP) continue;
        const push = (GAP - apart) / 2 / apart;
        a.x -= dx * push; a.y -= dy * push;
        b.x += dx * push; b.y += dy * push;
      }
    }
    for (const lantern of lanterns) if (lantern.x * lantern.side < LANE) lantern.x = LANE * lantern.side;
  }
  return lanterns;
}

export function countAt(lanterns, total, t) {
  return t >= ALL_LIT ? total : Math.min(total, lanterns.reduce((sum, lantern) => sum + (lantern.lit <= t ? lantern.count : 0), 0));
}

/** The month the light has reached, such as "Aug 2026". */
export function monthAt(calendar, t) {
  const { weeks } = calendar;
  const w = clamp(Math.floor(yearAt(t) * weeks.length), 0, weeks.length - 1);
  const [year, month] = weeks[w].contributionDays.at(-1).date.split("-");
  return `${MONTHS[Number(month) - 1]} ${year}`;
}

/** How far a lantern has risen: it lets go slowly, then climbs steadily, the busier the day the faster. Far ones climb more, so the whole sky fills. */
export function riseAt(lantern, t) {
  const s = Math.max(0, t - lantern.lift);
  return (1.3 + lantern.warmth * 2.2 + lantern.r2 * 1.6) * (1 + Math.max(0, lantern.y) * 0.028) * (s - 1.1 * (1 - Math.exp(-s / 1.1)));
}

/** How bright a lantern burns: it catches with a flare, and all of them draw one breath before they let go. */
export function glowAt(lantern, t) {
  const age = t - lantern.lit;
  if (age <= 0) return 0;
  const flare = smooth(0, 0.3, age) * (1 + 0.7 * Math.exp(-age * 3));
  const flicker = 0.94 + 0.06 * Math.sin(t * (5 + lantern.r * 5) + lantern.r * 50) * Math.sin(t * 8.3 + lantern.r2 * 90);
  const breath = 1 - 0.72 * smooth(ALL_LIT + 0.05, LIFT - 0.35, t) * (1 - smooth(LIFT - 0.15, LIFT + 0.55, t));
  const surge = 1 + 0.3 * smooth(LIFT - 0.1, LIFT + 0.6, t) * Math.exp(-Math.max(0, t - LIFT - 0.6) * 0.8);
  return flare * flicker * breath * surge * (0.75 + 0.5 * lantern.warmth);
}

/** Unlit paper waits folded under the surface, below the deepest trough; the flame's warm air fills it. */
export const fullAt = (lantern, t) => {
  const age = t - lantern.lit;
  return 0.2 + 0.8 * smooth(0.05, 0.95, age) + 0.05 * Math.sin(clamp(age - 0.6, 0, 1) * Math.PI * 2) * (1 - clamp(age - 0.6));
};

export function lanternAt(lantern, t) {
  const rise = riseAt(lantern, t);
  const sway = Math.min(rise * 0.1, 0.9);
  const water = 1 - clamp(rise / 0.8);
  const age = t - lantern.lit;
  const under = 0.25 * (1 - smooth(0, 0.7, age)) + (1 - smooth(-0.4, 0, age));
  return {
    x: lantern.x + Math.sin(t * 0.55 + lantern.r * 30) * sway + rise * 0.05,
    y: lantern.y + Math.cos(t * 0.47 + lantern.r2 * 17) * sway,
    z: rise - (0.07 + under) * water + 0.035 * Math.sin(t * 1.4 + lantern.r * 40) * water,
    tiltX: Math.sin(t * 0.9 + lantern.r * 40) * 0.07,
    tiltY: Math.cos(t * 0.8 + lantern.r2 * 40) * 0.07,
  };
}

/** The boat drifts toward the light. */
export const boatAt = (t) => ({
  x: 0.55,
  y: 0.55 * t,
  z: -0.1 + 0.03 * Math.sin(t * 1.3),
  roll: 0.05 * Math.sin(t * 1.15),
  pitch: 0.035 * Math.sin(t * 0.9 + 1),
  yaw: -0.62 + 0.04 * Math.sin(t * 0.4),
});

/** Far behind the boat in the dark, close when the light arrives, far again under the risen lanterns. */
export function cameraAt(t, tall = false) {
  const close = smooth(0.2, 7.6, t) * (1 - smooth(8.2, 13.7, t));
  const up = smooth(8.4, 11.2, t) * (1 - smooth(11.4, 14.6, t));
  return {
    x: mix(-1.1, -0.75, close),
    y: boatAt(t).y - mix(tall ? 15 : 18.5, tall ? 9 : 10.5, close),
    z: mix(1.9, 1.35, close),
    pitch: mix(tall ? 8.5 : 6.6, tall ? 5.5 : 4.2, close) + up * 1.8, // degrees over the horizon
    lens: tall ? 27 : 30, // millimetres, on a frame 36 mm wide
  };
}

/** Every number Blender needs, frame by frame, with the opening's run-up for the dissolve. */
export function storyboard(calendar, tall) {
  const lead = Math.round(DISSOLVE * FPS);
  const times = Array.from({ length: lead + DURATION * FPS }, (_, i) => (i - lead) / FPS);
  const lanterns = layout(calendar);
  const round = (list) => list.map((value) => Math.round(value * 1e4) / 1e4);
  return {
    lead,
    times: round(times),
    camera: times.map((t) => round(Object.values(cameraAt(t, tall)))),
    boat: times.map((t) => round(Object.values(boatAt(t)))),
    dusk: round(times.map((t) => smooth(0.5, ALL_LIT, t))),
    lanterns: lanterns.map((lantern) => ({
      size: 0.72 + lantern.warmth * 0.45,
      seed: lantern.r,
      path: times.map((t) => round([...Object.values(lanternAt(lantern, t)), glowAt(lantern, t), fullAt(lantern, t)])),
    })),
  };
}
