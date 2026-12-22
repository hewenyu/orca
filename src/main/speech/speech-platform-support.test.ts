import { describe, expect, it } from 'vitest'
import type { SpeechModelManifest } from '../../shared/speech/speech-types'
import {
  getSupportedSpeechModelSelection,
  getSupportedSpeechModels
} from './speech-platform-support'

const models: SpeechModelManifest[] = [
  {
    id: 'local',
    label: 'Local',
    provider: 'local',
    type: 'whisper',
    language: 'en',
    languages: ['en'],
    sampleRate: 16000,
    streaming: false
  },
  {
    id: 'cloud',
    label: 'Cloud',
    provider: 'openai',
    type: 'openai',
    language: 'en',
    languages: ['en'],
    sampleRate: 16000,
    streaming: false
  },
  {
    id: 'compatible',
    label: 'Compatible',
    provider: 'openai-compatible',
    type: 'openai',
    language: 'en',
    languages: ['en'],
    sampleRate: 16000,
    streaming: false
  }
]

describe('Windows ARM64 speech support', () => {
  it('only offers local models when a native recognizer is available', () => {
    expect(getSupportedSpeechModels(models, 'win32', 'arm64')).toEqual([])
    expect(getSupportedSpeechModels(models, 'win32', 'x64').map((model) => model.id)).toEqual([
      'local'
    ])
  })

  it('clears unsupported and legacy cloud selections', () => {
    expect(getSupportedSpeechModelSelection('local', models, 'win32', 'arm64')).toBe('')
    expect(getSupportedSpeechModelSelection('local', models, 'win32', 'x64')).toBe('local')
    expect(getSupportedSpeechModelSelection('cloud', models, 'win32', 'x64')).toBe('')
    expect(getSupportedSpeechModelSelection('compatible', models, 'win32', 'x64')).toBe('')
  })
})
