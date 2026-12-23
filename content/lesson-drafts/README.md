# Lesson review guide

These files contain instructor answer keys. Import a single JSON file into Lesson Studio as a draft. Keep the source files out of student downloads. Students should receive the published version through the lesson library. No import or publication runs at startup.

Start with [Stacks and Queues](../../api/src/fixtures/stacks-and-queues-vertical-slice.lesson.json). Complete the [review record](../../docs/LESSON_STACK_QUEUE_REVIEW.md) before scaling up. All seven lessons await review. Their narration is text with estimated caption timing.

| Draft | Student task |
| --- | --- |
| Stacks and queues | Predict the next removal under LIFO and FIFO |
| binary-search | Trace low and high through a sorted array |
| fcfs | Calculate waiting time and turnaround |
| relational-keys | Identify keys and relationships |
| osi-layers | Connect networking tasks to OSI layers |
| logic-gates | Evaluate gate outputs |
| linear-equations | Solve and verify an equation |

## Reusing a draft

1. Copy the closest subject file. Update the title, subject, topic and file name. Match the question bank's subject and topic names for practice comparisons.
2. Give each objective a short explanation, an original worked example and a teacher cue. Cite the references in groundingNotes. Record the current syllabus unit during review.
3. Alternate a diagram and a checkpoint for each objective. Show one change at a time. Give a hint that explains the next step and an explanation for the final answer. Use the binary search trace for multiple variables and FCFS for a numeric example.
4. Put the file alongside these drafts. The API draft test imports every lesson.json, checks caption text and end times, separates and restores keys, and grades the intended answers.
5. Have a subject reviewer solve the checkpoints independently. Have a bilingual reviewer read the script aloud. Record approved speech per scene, adjust duration and cue boundaries against the waveform, then verify playback at all speeds. Repeat review after any content change.

## Acceptance log

Record a row per check with the build SHA, lesson version, date, device and OS, network, reviewer, expected result, observation and decision. Leave untested cases pending.

- On a low-memory Android device, download a lesson with audio. Disconnect, restart, resume and seek. Confirm a pending checkpoint blocks forward navigation. Reconnect and submit once. Reopen and verify the saved result. Switch accounts and verify only the new account's downloads are listed.
- Interrupt a download on a slow connection. Check that incomplete assets are never played and retry succeeds. Compare caption changes to recorded speech at the start, middle and end after pausing, seeking and changing speed. Record measured offsets in milliseconds.
- With TalkBack and keyboard navigation, find the lesson, change playback position, enter a trace and retry. Repeat with large text and reduced motion. Verify that settled diagrams retain every step needed to answer.
- In a supervised pilot, report participation, first-try correctness, retries, missed checkpoints and same-topic practice counts before and after starting. Each comparison uses completed practice papers wholly within a 30-day window. Report missing samples separately. Different questions and self-selection limit comparisons. These counts cannot establish a causal improvement.
