import { afterEach, describe, expect, it } from 'vitest'
import { setMainHttpClient } from '../../network/http-client'
import { FEEDBACK_API_URL, postFeedback } from './feedback-request'

const SAMPLE_BODY = {
  feedback: 'The diff card shows a stray line number.',
  submissionType: 'feedback' as const,
  githubLogin: null,
  githubEmail: null,
  appVersion: '0.0.0-test',
  platform: 'darwin' as const,
  osRelease: '23.0.0',
  arch: 'arm64'
}

describe('postFeedback', () => {
  const originalFeedbackUrl = process.env.ORCA_FEEDBACK_API_URL

  afterEach(() => {
    setMainHttpClient(null)
    if (originalFeedbackUrl === undefined) {
      delete process.env.ORCA_FEEDBACK_API_URL
    } else {
      process.env.ORCA_FEEDBACK_API_URL = originalFeedbackUrl
    }
  })

  it('refuses posting to upstream orca.dev unless ORCA_FEEDBACK_API_URL is explicitly configured', async () => {
    delete process.env.ORCA_FEEDBACK_API_URL
    const calls: { url: string; init?: RequestInit }[] = []
    setMainHttpClient({
      proxySession: () => null,
      fetch: async (url, init) => {
        calls.push({ url, init })
        return new Response('{"ok":true}', { status: 200 })
      }
    })

    await expect(postFeedback(FEEDBACK_API_URL, SAMPLE_BODY)).rejects.toThrow(
      'https://github.com/hewenyu/orca/issues'
    )
    await expect(postFeedback('https://orca.dev/v1/feedback', SAMPLE_BODY)).rejects.toThrow(
      'https://github.com/hewenyu/orca/issues'
    )
    expect(calls).toHaveLength(0)
  })

  it('sends the feedback POST through the main proxy-aware HTTP client when ORCA_FEEDBACK_API_URL is configured', async () => {
    const customUrl = 'https://feedback.example.test/v1/feedback'
    process.env.ORCA_FEEDBACK_API_URL = customUrl
    const calls: { url: string; init?: RequestInit }[] = []
    setMainHttpClient({
      proxySession: () => null,
      fetch: async (url, init) => {
        calls.push({ url, init })
        return new Response('{"ok":true}', { status: 200 })
      }
    })

    const response = await postFeedback(FEEDBACK_API_URL, SAMPLE_BODY)

    expect(response.status).toBe(200)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe(customUrl)
    expect(calls[0]?.init?.method).toBe('POST')
  })
})
