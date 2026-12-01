---
name: grok-video
description: Use when the user asks to generate, continue, retrieve, or refine a Grok video, or asks for help writing a Grok Imagine Video prompt. Load the script-adaptation and AI Canvas skills when the task includes those stages.
---

# Grok Imagine video production

Use the current AI Canvas project and its configured Grok provider for the user's production workflow. Follow [ai-canvas-request-recovery](../ai-canvas-request-recovery/SKILL.md) and its request lifecycle for all canvas reads, writes, paid generations and recovery. Read [references/prompting-and-continuity.md](references/prompting-and-continuity.md) before writing a narrative shot prompt. Use `canvas-storyboard-prep` to prepare image/video nodes and [novel-drama-script](../novel-drama-script/SKILL.md) when the request includes adaptation or shot breakdown.
For multi-shot sequences, ensemble scenes, complex blocking, or disaster progression, also read [references/scene-blocking-and-shot-review.md](references/scene-blocking-and-shot-review.md) before preparing prompts.

## Before a request

- For episode production, use the approved scene-based shooting script and continuity-checked shot sequence as the source. Do not write prompts as isolated character or object descriptions when the action belongs to an established scene. Preserve scene geography, character blocking, background activity, story-clock order and the previous/next shot handoff.
- Read the active project, canvas and exact source/shotlist state. Resolve an existing image or video by stable shot ID and operation receipt before making a new request.
- When `shotlist_read` returns a ready bound video alongside separate idle `productionNodes`, treat them as different assets. Check the bound file label, operation receipt when available, source keyframe, prompt revision and actual file duration before reusing it. `ready` means an output exists, not that it matches the current prompt or has passed acceptance.
- Discover the live Grok Imagine Video model and its parameters through the connected tools. Use the current provider model ID explicitly when the user names it. Do not copy provider IDs, limits or default parameters from an old task.
- For still-image and keyframe generation in the user's AI-drama workflow, use the configured GPT Image interface when available. The user has rejected Grok for image generation because its image quality is inadequate. Reserve Grok for video requests the user wants routed through Grok, and verify the selected image model's live reference-image limit before composing the prompt.
- Before generation, resolve every @{nodeId:label} against the current canvas_query result. Copy the exact node ID and canonical label, and confirm the referenced node is present and has the intended media type. A filename alias or display label is not a substitute. After a context refresh, query again before reusing references.
- Send only parameters declared for the selected model and media kind by the current capability/schema. Canvas node fields or a neighboring model's parameters do not establish API support.
- Choose one input mode supported by the current schema. This may be text-to-video, image-to-video, reference images, or model-supported start/end frames. Do not combine modes that the API declares mutually exclusive.
- For a narrative shot, verify the shot against the episode event-coverage map and its prior/next state. Reuse the approved keyframe when available. Use only references that contribute identity, scene geometry, costume, prop state or a required endpoint. Assign each image a distinct role and use the exact model-supported reference notation.
- Before writing a sequence, map each script event to its visible evidence and shot, then define the shot's starting state, dominant action, supporting movement, exit state and motivated cut. In group scenes, keep background performers and the environment alive with coordinated, causally triggered movement while preserving one readable primary action.
- Use [references/shot-prompt-template.md](references/shot-prompt-template.md) for the image and image-to-video prompt structure. When an output teaches a transferable correction, record it with [references/production-learning-loop.md](references/production-learning-loop.md).
- Keep image payloads small. Prefer resized, compressed copies of a few necessary frames. Estimate base64 expansion at roughly 4/3 of raw image bytes and leave room for text, JSON and routing context. Target a serialized request below 48 MiB. Never attach a full contact sheet, source video, production-state JSON or every episode frame to a single generation request.
- For a direct or proxy API workflow, read [references/direct-api-bridge.md](references/direct-api-bridge.md) and verify the live protocol before submitting.

## Write the prompt

- Keep the user's language and exact dialogue. Translate only when asked or when the selected model requires a translation, and preserve an original alongside it.
- For image-to-video, treat the first frame as the visual source of truth. Describe the motion the model must add, the timing of the action, the camera path, visible cause and result, the endpoint and any continuity-critical detail.
- Describe one primary subject action and one compatible camera move. Make movements observable and physically reachable from the supplied starting frame.
- For dialogue, specify the speaker, exact line, delivery, mouth timing and relevant listener reaction. Use the actual recording to place the edit. Give a post-line hold only when an observable reaction or incoming action uses that time.
- For disaster and spectacle, show scale through people and architectural anchors. Specify the force source, first displacement, propagation through structure, peak, debris direction and aftermath. Keep the same architectural landmarks between before/during/after images.
- Separate story-clock time from playback time. Treat a stated countdown as event chronology, then select real-time display, ellipsis or cross-cutting according to the scene. Keep transition durations attached to events, not to arbitrary media clip length.
- For a scripted scene, carry forward the approved scene geography and beat sequence before writing a prompt. A prompt must locate the character in that shared space, preserve off-center background activity that matters, and connect its start/end state to adjacent shots. A set of attractive isolated portraits does not establish scene continuity.
- When an exact story interval is known, keep its event order intact while estimating each clip's playback length separately. Mark invented sub-intervals as production estimates. Compress elapsed time through visible crowd movement, changing environment, action, sound bridge or a clear cut, rather than a motionless dialogue tail.
- For still-image generation, prepare the exact starting state of this shot. Do not illustrate multiple moments in one frame. Put precise text such as signs, labels and screen graphics in post-production unless exact typography is verified.

## Submit and follow through

- Use the provider and schema already configured in AI Canvas. Add the specified model ID to `modelRef` when the user has identified the Grok model. Keep shotlist_read as the source for selected-shot facts. Include its mention only when the generation tool accepts shotlist references. For the AI Canvas 0.11.10 media_generate parser limitation, follow ai-canvas-request-recovery, use only real media-node references, and bind a successful output to the stable shot row.
- Use an operation key for paid generation. Record the returned operation identity and node ID. On timeout or unknown status, inspect the original receipt and pending-task state and resume that same task when allowed. Never create a duplicate paid submission to replace an uncertain request.
- If a request returns HTTP 413, inspect the original operation receipt, then plan a materially smaller request by reducing image count or dimensions and removing unrelated context. Do not repeat the same oversized payload.
- Inspect the resulting image/video at beginning, middle, end and at suspected action changes. Check character identity, action direction, object ownership, screen direction, scene anchors, audio/dialogue and motion physics. Mark the shot ready only after the full relevant interval plays correctly. Record the specific failure and change the prompt or source frame that caused it.
- Keep accepted output versions and references. Remove a rejected version only after confirming it is unbound and no current shot or edit depends on it. Reuse accepted images for video instead of paying to recreate them.

## Reusable knowledge

When production reveals a repeated failure, record the evidence, omitted instruction and a check that another shot can pass. Update [references/prompting-and-continuity.md](references/prompting-and-continuity.md) only with transferable methods. Keep project-specific names, guesses and unverified model behavior in the project record rather than in this skill.
