import { formatNumber } from '@/utils/number-format';

/** The ratio with the two decimals people read: "1.25" */
export const formatAcRatio = (ratio: number) => formatNumber(ratio, 2);
