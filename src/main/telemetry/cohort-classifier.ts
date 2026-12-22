// Keep the optional field for existing event types without reading the user's repositories.
export function getCohortAtEmit(): { nth_repo_added: undefined } {
  return { nth_repo_added: undefined }
}
