// Sample half-second windows so a single stall or good frame cannot cause
// a resize. Recover detail more slowly to avoid oscillating between sizes.
export class Resolution {
  scale = 1
  private elapsed = 0
  private frames = 0
  private fastWindows = 0

  update(dt: number) {
    this.elapsed += dt
    this.frames++
    if (this.elapsed < 0.5) return false
    const average = this.elapsed / this.frames
    this.frames = this.elapsed = 0
    this.fastWindows = average < 0.019 ? this.fastWindows + 1 : 0
    const previous = this.scale
    if (average > 0.026) this.scale = Math.max(0.625, this.scale - 0.125)
    else if (this.fastWindows >= 8) {
      this.scale = Math.min(1, this.scale + 0.125)
      this.fastWindows = 0
    }
    return this.scale !== previous
  }
}
