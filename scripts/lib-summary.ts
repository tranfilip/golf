import type { CourseData, CourseSummary } from "../src/game/course/types.ts";

/** What the home screen has to know about a course. */
export const summaryOf = (c: CourseData): CourseSummary => ({
  id: c.id, name: c.name, city: c.city, country: c.country, region: c.region, layout: c.layout, ...(c.series && { series: c.series }), holes: c.holes.length,
  par: c.holes.reduce((s, h) => s + h.par, 0), length: c.holes.reduce((s, h) => s + h.length, 0),
  pars: c.holes.map((h) => h.par),
});
