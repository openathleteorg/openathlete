/** HASH_PEPPER first, then the one it replaced while HASH_PEPPER_PREVIOUS is set */
export function peppersOf(config: {
  get(key: 'HASH_PEPPER' | 'HASH_PEPPER_PREVIOUS'): string | undefined;
}): string[] {
  return [config.get('HASH_PEPPER'), config.get('HASH_PEPPER_PREVIOUS')].filter(
    (pepper): pepper is string => Boolean(pepper),
  );
}
