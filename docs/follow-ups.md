# Follow-ups

Left for the owner to decide. The catalogue (tile kinds, modules, settings and canvas rules) was
copied from Jeeves unchanged, so much of it still speaks of templates and generated code although
Munkee generates nothing.

## Catalogue wording and rules that come from the code generator

- **Installed support.** `studio/packages/spec/src/installed-support.json` is a fixed copy of what
  the retired generator's registry reported as installed (templates, their consumers and output
  paths, callables, the `video-feature` preset, Runnable processes). The mouse and chat still check
  every command against it (`buildSupportedAuthoringCommand`), and it decides which settings the
  inspector offers. Decide whether settings and refusals should stop depending on "installed".
- **The generation model in the design format.** `generation.ts`, `generation-catalog.ts`,
  `generation-support.ts`, `generation-resolver.ts`, `module-generation.ts` and `module-status.ts`
  in `studio/packages/spec/src/`: a design's `generation` section, template selections derived
  from modules, and refusals worded as missing templates ("has no installed adapter", "requires a
  generation gap", "Runnable processes aren't installed in this studio's generator").
- **Words in the Studio.** The module menu's dots and the module page say Generated, Building block
  and You write it; statuses are Template, Stub, Custom and Refused; a module nothing covers says
  "Munkee doesn't generate this; you write it." (`studio/apps/web/src/studio/module-status.ts`,
  `studio/packages/spec/src/module-status.ts`).
- **Runnable processes.** An export option (`generation.processes`) whose only mouse control was a
  checkbox in Generate project, which is gone. Chat can still set it (`setRunnableProcesses`), and
  it still changes what the inspector shows (Request timeout, Concurrency limit, Concurrency, Front
  door, a stub-only queue's Provider). The chat agent's instructions still say it can do "exactly
  what the mouse can". Give it a mouse control, or remove it and the settings that depend on it.
- **Template-only kinds.** YouTube's bindings (`youtube-upload`, `youtube-watch`,
  `youtube-search`), the video modules (Video encoder, Video packager, Video thumbnailer,
  Multipart uploads, Lifecycle writer) and the legacy tile kinds (Billing, Notification, Redirect,
  Gateway) exist for the old templates and studies.
- **Readiness.** `design-readiness.ts`, `readiness-artifacts.ts` and `readiness-subject.ts` check
  designs against template manifests, generated receipts and runtime evidence, and the design scope
  keeps a built-in `tinyurl-create-resolve` profile (`design-scope.ts`,
  `tinyurl-readiness-profile.json`). Blueprint v3 reports this readiness.
- **The blueprint** is still described as "the read-only code-generation boundary", with a JSON
  schema "for a generator outside this repository" (`studio-blueprint.ts`,
  `studio/apps/server/src/design/service.ts`).
- **Old names inside formats.** These keep "jeeves" because they are hashed or stored identities:
  `jeeves.tinyurl.composition.v1`, `jeeves.tinyurl.profile.v1`, `jeeves.template-manifest.v1`,
  `jeeves.generated-receipt.v1`, `jeeves.runtime-evidence.v1`, `jeeves.runtime-suite.v1`/`v2`, the
  generated identities `jeeves-workload-<tile>` and `jeeves-service-<tile>`, and the webhook
  receiver's signature format value `jeeves` (its label now reads Munkee).
- **Comments** across `studio/packages/spec` and `studio/packages/board` cite the old studies
  (TinyURL, marketplace, YouTube v3), plan unit codes (RG05, V3-19, QL04, SD03 and others) and
  generated code.

## Left as they were

- **Test designs.** Tests bring their own designs: the old studies and the small field-project
  designs some tests used were moved into `studio/packages/spec/src/fixtures/` (`studies/`,
  `workload.ts`, `youtube-v2-design.json` and others). Nothing in the product offers them. Some
  test names still carry their old unit codes (RG12, WD10 and others).
- **Unused CSS from Jeeves**, unused there too: `msg-u`, `lane-kind-icon`, `lane-kind-name`,
  `lane-owner-fallback`, `w3`, `studio-component-meta`, `studio-inspector-tabs`,
  `studio-legacy-access`.
- **CI.** `.github/workflows/ci.yml` runs the checks on GitHub, but the repository is local only.
- **No Docker image.** Jeeves's single-container image packaged the generator and field-project
  inputs, so it was not carried over. `pnpm test:e2e:docker` (Playwright in Docker) remains.
- **E2E under WSL.** A run can fail when WSL reports `net::ERR_NETWORK_CHANGED` while Vite serves a
  module, leaving a blank page; the same tests pass when run again.
