import { z } from 'zod';

export const aiOutputLocaleSchema = z.enum([
  'en',
  'fr',
  'it',
  'es',
  'pt-BR',
  'de',
  'pl',
  'nl',
  'ja',
  'zh-Hant',
  'zh-Hans',
]);
