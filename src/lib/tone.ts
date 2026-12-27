export const TONES = {
  clean: { name: 'Clean', text: 'A steady, pure tone.' },
  chirp: {
    name: 'Chirp',
    text: 'The pitch slides at the start of each signal, like a transmitter with a weak power supply.',
  },
  drift: { name: 'Drift', text: 'The pitch wanders slowly, like a transmitter with worn or warming parts.' },
  hum: { name: 'Hum', text: 'A rough tone with mains hum, like a transmitter with failing capacitors.' },
  buzzer: { name: 'Buzzer', text: 'A harsh buzz, like a mechanical practice set.' },
  spark: { name: 'Spark', text: 'A raspy, noisy tone, like an early spark transmitter.' },
}

export type ToneType = keyof typeof TONES

const RAMP = 0.005

let noise: AudioBuffer | null = null

function noiseBuffer(ac: AudioContext): AudioBuffer {
  if (!noise) {
    noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate)
    const samples = noise.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  }
  return noise
}

/** A keyed tone. Silent until `on`, and used for one playback. */
export class Tone {
  private envelope: GainNode
  private sources: AudioScheduledSourceNode[] = []
  private nodes: AudioNode[] = []
  private main: OscillatorNode

  constructor(
    private ac: AudioContext,
    private type: ToneType,
    private pitch: number,
    private level: number,
    onEnd?: () => void,
  ) {
    this.envelope = ac.createGain()
    this.envelope.gain.value = 0
    this.envelope.connect(ac.destination)
    this.main = this.oscillator('sine', pitch)
    this.build()
    this.main.onended = () => {
      for (const node of [...this.sources, ...this.nodes, this.envelope]) node.disconnect()
      onEnd?.()
    }
    for (const source of this.sources) source.start()
  }

  private oscillator(type: OscillatorType, frequency: number): OscillatorNode {
    const osc = this.ac.createOscillator()
    osc.type = type
    osc.frequency.value = frequency
    this.sources.push(osc)
    return osc
  }

  private gain(value: number): GainNode {
    const node = this.ac.createGain()
    node.gain.value = value
    this.nodes.push(node)
    return node
  }

  private filter(type: BiquadFilterType, frequency: number, q: number): BiquadFilterNode {
    const node = this.ac.createBiquadFilter()
    node.type = type
    node.frequency.value = frequency
    node.Q.value = q
    this.nodes.push(node)
    return node
  }

  /** Harsh tones are turned down, because they sound louder than a sine. */
  private build() {
    const { main, envelope, pitch } = this
    switch (this.type) {
      case 'clean':
      case 'chirp':
        main.connect(envelope)
        break
      case 'drift':
        this.oscillator('sine', 0.45)
          .connect(this.gain(pitch * 0.025))
          .connect(main.frequency)
        this.oscillator('sine', 5.3)
          .connect(this.gain(pitch * 0.005))
          .connect(main.frequency)
        main.connect(envelope)
        break
      case 'hum': {
        const ripple = this.gain(0.6)
        this.oscillator('sawtooth', 100).connect(this.gain(0.4)).connect(ripple.gain)
        main.connect(ripple).connect(envelope)
        break
      }
      case 'buzzer':
        main.type = 'square'
        main
          .connect(this.filter('lowpass', pitch * 4, 0.7))
          .connect(this.gain(0.4))
          .connect(envelope)
        break
      case 'spark': {
        main.type = 'sawtooth'
        const mix = this.gain(0.55)
        const hiss = this.ac.createBufferSource()
        hiss.buffer = noiseBuffer(this.ac)
        hiss.loop = true
        this.sources.push(hiss)
        // The hiss crackles in time with the tone, as each spark fires.
        const crackle = this.gain(0.3)
        main.connect(this.gain(0.5)).connect(crackle.gain)
        hiss
          .connect(this.filter('bandpass', pitch * 3, 0.8))
          .connect(crackle)
          .connect(mix)
        main.connect(this.filter('lowpass', pitch * 5, 0.7)).connect(mix)
        mix.connect(envelope)
      }
    }
  }

  on(t: number) {
    const { gain } = this.envelope
    gain.setValueAtTime(0, t)
    gain.linearRampToValueAtTime(this.level, t + RAMP)
    if (this.type === 'chirp') {
      this.main.frequency.setValueAtTime(this.pitch * 1.12, t)
      this.main.frequency.exponentialRampToValueAtTime(this.pitch, t + 0.07)
    }
  }

  off(t: number) {
    const { gain } = this.envelope
    gain.setValueAtTime(this.level, t - RAMP)
    gain.linearRampToValueAtTime(0, t)
  }

  /** Releases the tone at a set time. */
  end(t: number) {
    for (const source of this.sources) source.stop(t)
  }

  /** Fades out now, whatever was planned. */
  cut() {
    const now = this.ac.currentTime
    this.envelope.gain.cancelScheduledValues(now)
    this.envelope.gain.setTargetAtTime(0, now, RAMP / 2)
    this.end(now + 0.05)
  }
}
