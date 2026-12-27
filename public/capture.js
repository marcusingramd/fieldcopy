// Passes microphone samples to the page in small blocks.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.block = new Float32Array(2048)
    this.size = 0
  }
  process([input]) {
    const samples = input[0]
    if (!samples) return true
    for (const sample of samples) {
      this.block[this.size++] = sample
      if (this.size === this.block.length) {
        this.port.postMessage(this.block)
        this.size = 0
      }
    }
    return true
  }
}
registerProcessor('capture', Capture)
