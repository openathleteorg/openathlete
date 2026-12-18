import client, { routes } from '@/utils/axios';

import {
  MIGRATION_SOURCE,
  MigrationHelpRequestDto,
  MigrationImportDto,
} from '@openathlete/shared';

export interface CreateMigrationImportInput {
  source: MIGRATION_SOURCE;
  /** Export files; none for a source read through its API (intervals.icu) */
  files: File[];
  /** A coach importing into an athlete's calendar */
  athleteId?: number;
  /** Templates only, nothing in a calendar */
  libraryOnly?: boolean;
  /** intervals.icu: the user's API key, read once by the server */
  apiKey?: string;
  /** The instance's team handles it */
  assisted?: boolean;
  /** What the user tells the team */
  note?: string;
}

export class MigrationAPI {
  /** Asks the instance's team to move the coach's team over with them */
  static async requestHelp(dto: MigrationHelpRequestDto) {
    await client.post(routes.migration.help, dto);
  }

  static async list() {
    const res = await client.get<MigrationImportDto[]>(routes.migration.list);
    return res.data;
  }

  static async get(migrationImportId: number) {
    const res = await client.get<MigrationImportDto>(
      routes.migration.get(migrationImportId),
    );
    return res.data;
  }

  /** Uploads the export; `onProgress` receives the share sent, 0 to 1 */
  static async create(
    input: CreateMigrationImportInput,
    onProgress?: (share: number) => void,
  ) {
    const body = new FormData();
    // Multer reads the text fields before the files only when they come first
    body.append('source', input.source);
    if (input.libraryOnly) body.append('libraryOnly', 'true');
    else if (input.athleteId) body.append('athleteId', String(input.athleteId));
    if (input.apiKey) body.append('apiKey', input.apiKey);
    if (input.assisted) body.append('assisted', 'true');
    if (input.note?.trim()) body.append('note', input.note.trim());
    for (const file of input.files) body.append('files', file, file.name);
    const res = await client.post<MigrationImportDto>(
      routes.migration.create,
      body,
      {
        onUploadProgress: (event) => {
          if (onProgress && event.total) onProgress(event.loaded / event.total);
        },
      },
    );
    return res.data;
  }

  static async confirm(migrationImportId: number) {
    const res = await client.post<MigrationImportDto>(
      routes.migration.confirm(migrationImportId),
    );
    return res.data;
  }

  static async undo(migrationImportId: number) {
    const res = await client.post<MigrationImportDto>(
      routes.migration.undo(migrationImportId),
    );
    return res.data;
  }
}
