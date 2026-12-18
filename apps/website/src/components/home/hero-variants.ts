/** Test variants of the home hero, besides the control (a plain module: server pages read it). */
export const HOME_TEST_VARIANTS = ['b', 'c', 'd'] as const;
export type HomeHeroVariant = 'control' | (typeof HOME_TEST_VARIANTS)[number];
