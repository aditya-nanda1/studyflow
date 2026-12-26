export function remainingFocusSeconds(originalDuration, focusedSeconds) {
  if (originalDuration === null) return null;
  return Math.max(0, originalDuration - Math.max(0, focusedSeconds));
}

export function completedFocusSeconds(previouslyFocused, currentSegment) {
  return Math.max(0, previouslyFocused) + Math.max(0, currentSegment);
}
