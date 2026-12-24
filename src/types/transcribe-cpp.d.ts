declare module 'transcribe-cpp' {
  export type TranscribeOptions = {
    timestamps?: 'none' | 'word' | 'segment'
    language?: string
    prompt?: string
    signal?: AbortSignal
  }

  export type StreamOptions = TranscribeOptions

  export type StreamFeedResult = {
    resultChanged: boolean
    audioCommittedMs: number
  }

  export type Stream = {
    readonly text: { readonly full: string }
    feed(samples: Float32Array): Promise<StreamFeedResult>
    finalize(): Promise<void>
    reset(): void
  }

  export type Session = {
    run(samples: Float32Array, options?: TranscribeOptions): Promise<{ text: string }>
    stream(options?: StreamOptions): Promise<Stream>
  }

  export type VadSession = {
    streamFeed(
      samples: Float32Array,
      options?: { signal?: AbortSignal }
    ): Promise<{ probs: readonly number[] }>
    streamFlush(): Promise<{ probs: readonly number[] }>
    dispose(): void
  }

  export type TranscribeModel = {
    readonly capabilities: {
      readonly languages: readonly string[]
      readonly nativeSampleRate: number
      readonly supportsStreaming: boolean
    }
    readonly vadInfo: {
      readonly sampleRate: number
      readonly frameSamples: number
    }
    supports(feature: string): boolean
    createSession(options?: { nThreads?: number }): Session
    createVadSession(options?: { nThreads?: number }): VadSession
    dispose(): void
  }

  export const TranscribeModel: {
    load(path: string, options?: { backend?: 'cpu' | 'gpu' }): Promise<TranscribeModel>
  }

  export class Aborted extends Error {}

  export class OutputTruncated extends Error {
    readonly partialResult?: { readonly text?: string }
  }

  export function initialize(): Promise<void>
}
