export const COURT = {
  WIDTH: 10,
  LENGTH: 20,
  HALF_WIDTH: 5,
  HALF_LENGTH: 10,
  LINE_WIDTH: 0.05,
  LINE_HEIGHT: 0.002,
  SERVICE_LINE_Z: 6.95,
  NET: {
    Z: 0,
    HEIGHT_CENTER: 0.88,
    HEIGHT_POST: 0.92,
    POST_SIZE: 0.08,
    TAPE_HEIGHT: 0.05,
  },
  GLASS: {
    THICKNESS: 0.012,
    BACK: { HEIGHT: 4 },
    SIDE_TALL: { Z_MIN: 8, Z_MAX: 10, HEIGHT: 4 },
    SIDE_LOW: { Z_MIN: 6, Z_MAX: 8, HEIGHT: 3 },
  },
  FENCE: {
    Z_MIN: 0,
    Z_MAX: 6,
    HEIGHT: 3,
    MESH_SIZE: 0.1,
    FRAME_SIZE: 0.06,
  },
  // Huecos de acceso en la reja lateral (uno por lateral y campo, simétricos respecto a la red).
  DOOR: { Z_MIN: 2.45, Z_MAX: 3.5, HEIGHT: 2 },
  OUTSIDE: { RUN: 4, PAST_NET: 3, BALL_LIMIT: 8 },
};

export const PHYSICS = {
  GRAVITY: -9.81,
  MAX_DT: 0.05,
  SUB_STEPS: 4,
  BALL_RADIUS: 0.0335,
  AIR_DRAG: 0.12,
  RESTITUTION: {
    FLOOR: 0.75,
    GLASS: 0.7,
    FENCE: 0.35,
    NET: 0.1,
  },
  FRICTION: {
    FLOOR: 0.85,
    GLASS: 0.9,
    FENCE: 0.6,
  },
  FENCE_NOISE: 0.35,
  // Bola que roza la cinta de la red y pasa: pierde velocidad y salta un poco.
  TAPE: { KEEP_X: 0.8, KEEP_Z: 0.55, HOP: [0.5, 1.6] },
};

export const PLAYER = {
  SPEED: 5,
  HEIGHT: 1.8,
  RADIUS: 0.3,
  REACH: 1.1,
  HIT_HEIGHT_MAX: 2.4,
  FLAT_POWER: 18,
  LOB_POWER: 13,
  START_Z: 8.5,
};

export const COLORS = {
  BACKGROUND: 0x0d1117,
  FLOOR: 0x1f5fa8,
  LINE: 0xffffff,
  NET: 0x111111,
  NET_TAPE: 0xffffff,
  POST: 0x2b2b2b,
  GLASS: 0xbfe6ff,
  FENCE: 0x9aa3ad,
  FRAME: 0x3a3f44,
  BALL: 0xd8f53a,
  PLAYER: 0xe63946,
  AI: 0x2a9d8f,
};
