import { GATE } from './config.js';

export class Gate {
  constructor() {
    this.open = true;
    this.amount = 1;
    this.doors = [];
  }

  attach(arena) {
    this.doors = GATE.doors
      .map(({ node, swingSign }) => ({ node: arena.getObjectByName(node), swingSign }))
      .filter((d) => d.node);
    this.#pose();
  }

  update(dt) {
    const target = this.open ? 1 : 0;
    const step = GATE.swingRate * dt;
    this.amount += Math.min(Math.max(target - this.amount, -step), step);
    this.#pose();
  }

  #pose() {
    for (const d of this.doors) d.node.rotation.y = d.swingSign * this.amount * GATE.openAngle;
  }
}
