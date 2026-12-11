import { UserRole } from '@openathlete/shared';

export type SpaceContextType = {
  space: UserRole;
  /** Opens the space's home, unless `stay`: a page reached by a link */
  setSpace: (space: UserRole, options?: { stay?: boolean }) => void;
};
