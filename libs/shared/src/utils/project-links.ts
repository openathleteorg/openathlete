/**
 * The accounts of the open-source project, the same on every instance: the
 * website, the app and the emails link to them from here.
 */
export const PROJECT_LINKS = {
  website: 'https://openathlete.org',
  github: 'https://github.com/openathleteorg/openathlete',
  discord: 'https://discord.gg/j4PP6tDwuP',
  youtube: 'https://www.youtube.com/@openathlete',
  instagram: 'https://www.instagram.com/openathleteorg/',
  buyMeACoffee: 'https://buymeacoffee.com/openathlete',
} as const;

export type SocialAccountId = 'github' | 'discord' | 'youtube' | 'instagram';

/** Where people follow the project, in the order every list shows them */
export const SOCIAL_ACCOUNTS: ReadonlyArray<{
  id: SocialAccountId;
  name: string;
  url: string;
}> = [
  { id: 'youtube', name: 'YouTube', url: PROJECT_LINKS.youtube },
  { id: 'instagram', name: 'Instagram', url: PROJECT_LINKS.instagram },
  { id: 'discord', name: 'Discord', url: PROJECT_LINKS.discord },
  { id: 'github', name: 'GitHub', url: PROJECT_LINKS.github },
];
