import { downloadFile } from '@/utils/csv';
import { ShareFileOutcome, shareFile } from '@/utils/share-file';

const fileName = (year: number) => `openathlete-${year}.png`;

/**
 * Hands the image to the system's share sheet with a line of text.
 * Resolves to what happened, so the story can say it. The story offers it
 * only where `canShareFiles()`.
 */
export function shareYearReview(
  image: Blob,
  { year, title, text }: { year: number; title: string; text: string },
): Promise<ShareFileOutcome> {
  const file = new File([image], fileName(year), { type: 'image/png' });
  return shareFile(file, { title, text });
}

/** Offered only where `canSaveFiles()` */
export function saveYearReviewImage(image: Blob, year: number) {
  downloadFile(fileName(year), image);
}
