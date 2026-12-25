// TweetNaCl probes self.crypto before it tries Node's CommonJS loader.
if (!('self' in globalThis)) {
  Object.defineProperty(globalThis, 'self', { value: globalThis, configurable: true })
}
