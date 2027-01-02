/** Stroke of a swimming step */
export enum SWIM_STROKE {
  FREESTYLE = 'FREESTYLE',
  BACKSTROKE = 'BACKSTROKE',
  BREASTSTROKE = 'BREASTSTROKE',
  BUTTERFLY = 'BUTTERFLY',
  /** Individual medley */
  IM = 'IM',
  /** Individual medley in reverse order */
  RIMO = 'RIMO',
  MIXED = 'MIXED',
  /** The swimmer's choice */
  CHOICE = 'CHOICE',
}

/** Drill of a swimming step, done in its stroke */
export enum SWIM_DRILL {
  KICK = 'KICK',
  PULL = 'PULL',
  /** Any other technique drill */
  DRILL = 'DRILL',
}

/** Equipment of a swimming step: one, as watches take it */
export enum SWIM_EQUIPMENT {
  FINS = 'FINS',
  KICKBOARD = 'KICKBOARD',
  PADDLES = 'PADDLES',
  PULL_BUOY = 'PULL_BUOY',
  SNORKEL = 'SNORKEL',
}
