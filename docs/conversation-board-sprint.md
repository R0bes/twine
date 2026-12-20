# Conversation Board Refactoring Sprint

Baseline: `4b0fa08` on local `main` and `origin/main`. The workspace was clean. The baseline regression suite had 123 passing tests.

The [roadmap](roadmap.md) and [transcription prototype](prototype-live-reconstruction.md) provide the implementation history. This sprint gives shared conversation editing and speech review priority. Keep the existing canvas, data store, audio files, and manual Buddy workflow.

## AP01 — Shared editing of board cards

- Remove agreement, rejection, and deletion requests for cards and references. Associated comments and highlights can also be edited or deleted by either editor.
- Keep existing `by` values as speaker attribution on cards. The card header shows the attributed speaker’s initial and color. Clicking it changes the attributed speaker without changing the session or the audio range.
- Keep legacy votes and deletion requests in existing documents for compatibility. Card behavior and Buddy deletion decisions ignore them. Keep version history and Buddy’s snapshot conflict checks.
- Review still promotes transcription drafts. Manual draft corrections mark the source so later automatic boundary or title processing respects them. Human split boundaries and reviewed cards stay protected.
- The board title proposal and participant seat flow are still tied to board access. Resolve them with AP02.

## Next — AP02

Preserve access tokens, administrator access, invite confirmation, and board deletion permissions. Keep `meta/people.a` and `meta/people.b` and the existing voice-profile keys as board-local participant data. Replace the client’s implicit profile-to-speaker synchronization with explicit editing of these participants. Give invited browsers board access without giving them a participant identity. Use independent session identity for edit locks and presence. Remove the Shared/Personal switch and the title approval tied to seats. Verify existing tokens, multiple guest devices, revoking access, and phone recording.

## Pending

- AP03 — Separate the manual composer from recording and review. Keep the recording pipeline and audio controls on the timeline.
- AP04 — Carry the target card through board open and invite flows. Reuse timeline selection and centering.
- AP05 — Extend Buddy’s manual exchange with conversation classification, relationships, and independent insights. Preserve existing exchange IDs, preview, conflict detection, and undo.
- AP06 — Prune obsolete UI and documentation, run targeted regressions, and exercise an actual phone recording and Buddy round trip.
