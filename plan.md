# Data Structure Animator VS Code Extension — Plan

## Goal

Build a VS Code extension that helps students, developers, and engineers understand data structures and algorithms by animating code they select in the editor. Implementation has begun with the extension foundation and a dedicated visualizer Webview; trace generation remains future work.

## Confirmed scope and decisions

- The selected code workflow is the primary interaction: users select code in the active VS Code editor and invoke the visualizer.
- Support JavaScript, Python, and C++ (not JavaScript alone).
- Use locally installed language tools: Node.js, Python, and a C++ compiler. Detect missing tools and provide clear setup guidance rather than bundling toolchains.
- Target eventual Visual Studio Marketplace publication, while packaging a `.vsix` for local testing.
- Use an explicit, matching tracing API/helper library in each language to emit animation events. Do not promise reliable automatic inference from arbitrary source code.
- Use a disposable child process per run and apply practical execution time, output, and resource limits where available.
- Treat child-process execution as containment for extension responsiveness, not a hardened security sandbox. Running selected code can still affect the user's machine; communicate this clearly.
- The requested catalog is broad. Organize support in stages, covering arrays/lists, linked lists, stacks, queues, hash tables, trees (including balanced trees), heaps, tries, and graphs, with common operations and graph/tree algorithms.
- The extension implementation is expected to use TypeScript for VS Code integration, with its interactive visualizer in a Webview; these are planning recommendations, not user-mandated constraints.

## Proposed architecture

1. A TypeScript extension contributes a command and editor context action for the current selection.
2. The extension determines the selected code's language, validates required local tooling, and launches the corresponding runner in a disposable child process.
3. Small language-specific helper APIs for JavaScript, Python, and C++ expose equivalent structure/operation calls and emit a common, versioned event format (for example, JSON Lines).
4. The extension validates and bounds runner output before forwarding events to a Webview. It reports unsupported language, missing toolchain, compile/runtime errors, timeouts, and malformed events explicitly.
5. The Webview presents a shared operation timeline, play/pause/step/speed controls, visual state, and concise explanations; structure-specific renderers consume the common event model.

## Implementation plan (when authorized)

1. **Define the trace contract and supported code workflow**
   - Specify how selected snippets import/include the helpers, which operations are traceable, event/state schemas, versioning, and source-location diagnostics.
   - Define language/compiler detection and supported C++ standards/toolchain expectations.
   - Document execution risks and the limits of child-process containment.
2. **Create the extension foundation**
   - Scaffold the TypeScript extension, commands, language selection, editor integration, Webview shell, and development/test workflow.
3. **Implement language runners and trace helpers**
   - Add JavaScript, Python, and C++ adapters plus their matching helper APIs.
   - Enforce bounded runtime/output behavior, terminate timed-out processes, validate events, and surface actionable errors.
4. **Build the visualizer and staged catalog**
   - Implement a reusable timeline/player and renderers for arrays/lists, linked lists, stacks, queues, hash tables, trees, heaps, tries, and graphs.
   - Add common operations and selected tree/graph algorithms, with explanations and consistent state transitions across all three languages.
5. **Validate and document**
   - Test event parity across languages, editor selection and error cases, UI playback, missing tools, compilation failures, and process limits.
   - Document installation/prerequisites, helper API usage, supported operations, and safety limitations.
   - Package a `.vsix` for local testing and plan Marketplace publication, including publisher setup and release validation.

## Considerations and open design details

- The common trace API and its examples must be simple enough for learners while allowing idiomatic syntax in each supported language.
- C++ compiler availability and invocation differ across Windows, macOS, and Linux; the initial supported compiler matrix must be chosen during implementation design.
- Resource limits and process termination are platform-dependent. Do not claim protection from malicious code without a verified OS-level sandbox.
- “Broad catalog” should be delivered in coherent milestones; validate the event contract and learner experience with a smaller first set before adding every renderer.
