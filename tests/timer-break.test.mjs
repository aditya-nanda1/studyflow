import test from 'node:test';
import assert from 'node:assert/strict';
import { completedFocusSeconds, remainingFocusSeconds } from '../src/timerMath.mjs';

test('a 90-minute session resumes with 65 minutes after 25 minutes of focus', () => {
  assert.equal(remainingFocusSeconds(90 * 60, 25 * 60), 65 * 60);
});

test('a 90-minute session resumes with 50 minutes after 40 minutes of focus', () => {
  assert.equal(remainingFocusSeconds(90 * 60, 40 * 60), 50 * 60);
});

test('break completion resumes the same remaining focus duration', () => {
  const focusedBeforeBreak = 25 * 60;
  assert.equal(remainingFocusSeconds(90 * 60, focusedBeforeBreak), 65 * 60);
});

test('a second break preserves progress from the first break and later focus segment', () => {
  const originalDuration = 90 * 60;
  const focusedBeforeFirstBreak = 20 * 60;
  const afterFirstResume = remainingFocusSeconds(originalDuration, focusedBeforeFirstBreak);
  const focusedBeforeSecondBreak = completedFocusSeconds(focusedBeforeFirstBreak, 15 * 60);
  assert.equal(afterFirstResume, 70 * 60);
  assert.equal(remainingFocusSeconds(originalDuration, focusedBeforeSecondBreak), 55 * 60);
});

test('the resumed countdown keeps progressing and completion totals one original session', () => {
  const originalDuration = 90 * 60;
  const focusedBeforeBreak = 25 * 60;
  const resumedSegment = 10;
  const focusedSoFar = completedFocusSeconds(focusedBeforeBreak, resumedSegment);
  assert.equal(remainingFocusSeconds(originalDuration, focusedSoFar), 64 * 60 + 50);
  assert.equal(completedFocusSeconds(focusedSoFar, remainingFocusSeconds(originalDuration, focusedSoFar)), originalDuration);
});

test('stopwatch sessions remain count-up sessions after a break', () => {
  assert.equal(remainingFocusSeconds(null, 25 * 60), null);
});
