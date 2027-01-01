-- Sports still possible during a period without training; empty: none
ALTER TABLE "cycle" ADD COLUMN     "allowed_sports" "sport_type"[] DEFAULT ARRAY[]::"sport_type"[];
