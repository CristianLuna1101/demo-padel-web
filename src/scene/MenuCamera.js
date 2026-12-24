// La cámara de los menús: da vueltas a la pista. Si la pantalla lleva el panel a un lado, la encaja en el hueco que deja.
const ORBIT = { RADIUS: 17, HEIGHT: 8, LOOK_Y: 0.5, SPEED: 0.08 };

// El hueco más grande que deja el panel de una pantalla: a su izquierda o encima. x, y: el centro.
export function freeSpace(screen) {
  const [w, h] = [window.innerWidth, window.innerHeight];
  const { left, top } = screen.querySelector('.panel').getBoundingClientRect();
  if (left * h > w * top) return { x: left / 2, y: h / 2, w: left, h };
  const high = Math.max(80, top);
  return { x: w / 2, y: high / 2, w, h: high };
}

export class MenuCamera {
  // fovOf(proporción): lo que hay que abrir la cámara para que quepa la pista (grados).
  constructor(camera, fovOf) {
    this.camera = camera;
    this.fovOf = fovOf;
    this.angle = 0;
  }

  update(dt, screen = null) {
    this.angle += dt * ORBIT.SPEED;
    const { camera } = this;
    camera.position.set(Math.sin(this.angle) * ORBIT.RADIUS, ORBIT.HEIGHT, Math.cos(this.angle) * ORBIT.RADIUS);
    camera.lookAt(0, ORBIT.LOOK_Y, 0);
    if (screen) this.#frame(freeSpace(screen));
  }

  #frame(free) {
    const { camera } = this;
    const [w, h] = [window.innerWidth, window.innerHeight];
    const half = Math.tan((this.fovOf(free.w / free.h) * Math.PI) / 360);
    camera.fov = (Math.atan((half * h) / free.h) * 360) / Math.PI;
    camera.aspect = w / h;
    camera.setViewOffset(w, h, w / 2 - free.x, h / 2 - free.y, w, h);
  }
}
