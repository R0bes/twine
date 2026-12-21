# Conversation Board Refactoring Sprint

> Closed on 2026-12-21. AP05b and AP05c are implemented; see [sprint-2026-12-21.md](sprint-2026-12-21.md) for the current state. The toggle between inline comments and side notes was replaced by meta objects.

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


## Acceptance feedback and follow-up scope (2026-12-20)

- User verified: orange draft boundary, source audio playback, live recording, auto-follow, file import, manual input and draft acceptance (provisional). Merge control and speaker avatar rendering need retesting.
- Conversation order is fixed. Remove card/section drag handles and arbitrary insertion affordances; subsequent contributions append to the timeline. Existing text and source ranges remain editable/reviewable. Comments are separately attached to cards, not inserted as spoken dialogue.
- Drafts: compact centered merge affordance for consecutive source ranges, identical circular speaker controls in input and cards, hover previews the other speaker, top and bottom icon-only swap and double-check accept-all.
- Card links: copy an access-controlled URL with board and card IDs; open and center after board data loads. Preserve target through initial profile setup and, still to do, invite/join on a fresh browser. A link does not itself grant access.
- Participant defaults: prefill the local editor profile for an unconfigured first recording. Existing participant names must not be overwritten. Current profiles are browser-local, not global accounts. Reusable voice enrollment is a separate AP02 follow-up: explicitly enroll/replace/delete the user's own embedding, reuse only when that editor chooses their board participant, keep board-local samples as fallback, never export voiceprints or audio in Buddy JSON. Design storage and access around the actual cookie/editor identity, not display names. Do not silently promote a conversation-derived voice profile to a reusable personal profile.

## AP05 — Buddy manual round trip and staged review

No ChatGPT API. Separate reusable initial prompt from each current board JSON exchange. Copy prompt once, then copy current exchange, paste returned changes into Twine; repeat with a fresh exchange ID and latest board in the same chat. File-based exchange remains available. Export only accepted conversation entries and their structure, not the orange transcription draft queue or private voiceprints. Existing comments, references, marks and conversation order are part of the context.

Five progressively interpretive modes: (1) repair clear transcription errors, (2) add basic card classification, (3) flag important statements and connect questions to answers, (4) propose deeper cross-card relationships, (5) analyze communication, open concerns and potential misunderstandings. Buddy separates literal evidence from uncertain interpretation, offers both perspectives without adjudicating guilt or attributing hidden motives. Never present invented text as a participant's own statement.

Implementation stages:
- AP05a: copy initial instructions and exchange to clipboard; paste JSON into existing validated preview; retain file import and export.
- AP05b: persist a staged proposal set separate from actual cards (and orange drafts). Show proposed field diffs on the affected cards, proposed references and Buddy-authored comments/insights in the conversation area with a distinctive bright-green accent. Do not attribute Buddy annotations to either person. Provide individual accept/dismiss and bulk accept, guarded by current snapshot conflict checks; preserve atomic dependent operations, undo and accepted source order. Importing alone does not mutate accepted dialogue. Apply source corrections explicitly; never move/delete original statements as a side effect of analysis.
- AP05c: add first-class comment and insight round-trip support with stable references, including insight-only answers and repeated exchanges. Provide visible per-level controls and end-to-end testing against the live workflow. Until AP05b/c are complete, the legacy preview still requires one bulk apply; insights/comments are not yet fully supported.

## Acceptance follow-up (2026-12-21)

- Card links accepted in the practical test; canonical URL uses `?b=…&c=…`. Read old `card` links for compatibility.
- Retain the compact hover actions, but omit date/time actions for source-timed cards. Keep revision history as a selected-card detail, not an approval mechanism. Manual dates on older, non-source cards remain editable.
- Provide a browser-local toggle between inline comments and side notes. Side notes retain their card association and can be moved without changing the order of the conversation. Meta objects have their own green Buddy attribution and may reference several conversation cards; their positions are independent of conversation order.
- Buddy practical test: stages 1–4 and the clipboard exchange work. A fresh export is required for each subsequent change request because the exchange is a conflict-check snapshot. Stage 5 had returned insights in `buddyState.insights` without visible objects. Upon accepted import, materialize insights as independent board metadata, resolve their current exchange card IDs, render them beside the conversation and export their current aliases in the next exchange. Empty `buddyState` is a no-op; unspecified state keys are preserved. Previously accepted state-only insights are migrated on the next accepted import; if their original exchange is unknown, do not guess their anchors.
- AP05b remains open for individual green proposal accept/dismiss before applying changes; currently the existing bulk preview is the acceptance gate. AP05c still needs independent comment round-trip and full practical testing.
