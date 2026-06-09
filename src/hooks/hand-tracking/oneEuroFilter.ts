export class OneEuroFilter {
  private minCutoff: number;
  private beta: number;
  private dCutoff: number;
  private xPrev: number | null = null;
  private dxPrev: number = 0;
  private tPrev: number | null = null;

  constructor(minCutoff = 1.0, beta = 0.0, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  updateParams(minCutoff: number, beta: number) {
    this.minCutoff = minCutoff;
    this.beta = beta;
  }

  filter(x: number, t: number): number {
    if (this.xPrev === null || this.tPrev === null) {
      this.xPrev = x;
      this.tPrev = t;
      return x;
    }

    const dt = (t - this.tPrev) / 1000; // in seconds
    if (dt <= 0.0001) return this.xPrev;

    // Estimate derivative (speed of change)
    const dx = (x - this.xPrev) / dt;
    const alpha_d = this.alpha(dt, this.dCutoff);
    const dxHat = alpha_d * dx + (1 - alpha_d) * this.dxPrev;

    // Use speed of change to adjust cutoff frequency dynamically
    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const alpha = this.alpha(dt, cutoff);
    const xHat = alpha * x + (1 - alpha) * this.xPrev;

    this.xPrev = xHat;
    this.dxPrev = dxHat;
    this.tPrev = t;

    return xHat;
  }

  private alpha(dt: number, cutoff: number): number {
    const tau = 1.0 / (2 * Math.PI * cutoff);
    return 1.0 / (1.0 + tau / dt);
  }

  reset() {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }
}

export class OneEuroFilter2D {
  private filterX: OneEuroFilter;
  private filterY: OneEuroFilter;

  constructor(minCutoff = 1.0, beta = 0.0, dCutoff = 1.0) {
    this.filterX = new OneEuroFilter(minCutoff, beta, dCutoff);
    this.filterY = new OneEuroFilter(minCutoff, beta, dCutoff);
  }

  updateParams(minCutoff: number, beta: number) {
    this.filterX.updateParams(minCutoff, beta);
    this.filterY.updateParams(minCutoff, beta);
  }

  filter(x: number, y: number, t: number): { x: number; y: number } {
    return {
      x: this.filterX.filter(x, t),
      y: this.filterY.filter(y, t)
    };
  }

  reset() {
    this.filterX.reset();
    this.filterY.reset();
  }
}

export class OneEuroFilter3D {
  private filterX: OneEuroFilter;
  private filterY: OneEuroFilter;
  private filterZ: OneEuroFilter;

  constructor(minCutoff = 1.0, beta = 0.0, dCutoff = 1.0) {
    this.filterX = new OneEuroFilter(minCutoff, beta, dCutoff);
    this.filterY = new OneEuroFilter(minCutoff, beta, dCutoff);
    this.filterZ = new OneEuroFilter(minCutoff, beta, dCutoff);
  }

  updateParams(minCutoff: number, beta: number) {
    this.filterX.updateParams(minCutoff, beta);
    this.filterY.updateParams(minCutoff, beta);
    this.filterZ.updateParams(minCutoff, beta);
  }

  filter(x: number, y: number, z: number, t: number): { x: number; y: number; z: number } {
    return {
      x: this.filterX.filter(x, t),
      y: this.filterY.filter(y, t),
      z: this.filterZ.filter(z, t)
    };
  }

  reset() {
    this.filterX.reset();
    this.filterY.reset();
    this.filterZ.reset();
  }
}

