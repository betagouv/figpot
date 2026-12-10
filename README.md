# figpot

This library is **a Figma to Penpot converter and synchronizer supporting variants**, it will fit your needs:

- To migrate from Figma to Penpot _(one-time transfer)_
- To provide your design system onto Penpot while keeping Figma as a source of truth _(incremental transfers)_
  - It can be automated and requires no intervention
  - Across synchronizations any file element will keep its unique identifier, so users relying on your file won't have bindings broken

[![npm package][npm-img]][npm-url]
[![Build Status][build-img]][build-url]
[![Downloads][downloads-img]][downloads-url]
[![Issues][issues-img]][issues-url]
[![Commitizen Friendly][commitizen-img]][commitizen-url]
[![Semantic Release][semantic-release-img]][semantic-release-url]

## Usage

### One-time transfer

Open your [Figma](https://www.figma.com/files/) document inside the browser and copy its identifier _(for `https://www.figma.com/design/CptbnRHeDv3pzOai91abcd/` the ID is `CptbnRHeDv3pzOai91abcd`)_.

Then make sure to have [Node.js](https://nodejs.org/) installed and simply run:

```shell
npx @betagouv/figpot deps # required to have a 100% complete synchronization, if not wanted use `--no-hydrate` on the following command
npx @betagouv/figpot document synchronize -d CptbnRHeDv3pzOai91abcd
```

The command will then ask you:

- for access tokens required to reach both Figma and Penpot (to avoid typing them each time, have a look at the `Usage > Advanced` section)
- where to locate the result into Penpot

_Penpot user email and password are required to synchronize final details simulating a browser locally. If needed you can skip this with the parameter `--no-hydrate`. See the FAQ to better understand the hydratation process._

### Incremental transfers

To have a real incremental experience the library needs to remember the bindings between Figma elements and those into Penpot. This takes place into a file named `.../figpot/documents/figma_$ID/export/penpot_$ID/mapping.json` that is saved locally.

If you intend to perform synchronizations from a new machine, or from a server that resets its storage at each start, you need to make sure saving and restoring this file each time.

### Avoid command prompts

#### Command parameters

Selecting the same Penpot file target over and over can be annoying. You can use the parameter `-d` as `-d <figmaId>:<penpotId>` to skip those prompts, and this is also true when specifying libraries with `-l <figmaId>:<penpotId>`.

#### Variables

It's possible to prefill some environment variables to avoid typing information each time:

- `FIGMA_ACCESS_TOKEN` _(the token can be created from your account settings under `Personal access tokens` section, with **read-only** scopes like `File content, File metadata, Library assets, Library content, Projects, Team library content`)_
- `PENPOT_ACCESS_TOKEN` _(the token can be created from your account settings under `Access tokens` tab. And if your instance does not enable access tokens, you can use instead the value of the `auth-token` cookie of a logged-in browser prefixed with `Bearer ` but it will expire with the session)_
- `PENPOT_USER_EMAIL` _(email used for your account)_
- `PENPOT_USER_PASSWORD` _(password used for your account)_

Optional ones:

- `PENPOT_BASE_URL` _(by default it's `https://design.penpot.app` but it has to be changed in case you use a custom Penpot instance)_

#### Warnings

Warnings to manually skip are emitted if:

- Your file size goes over Penpot recommandations _(see the FAQ for more details)_
- When synchronizing with no previous `mapping.json` _(we want to make sure you won't override a Penpot file by mistake)_

In case of a CI/CD pipeline you want to automate this, you can use `--ci` as parameter to answer "yes" to all confirm prompts. Use it with caution.

### More advanced usage

It's possible to:

- Filter Figma elements by names (it can be for colors, nodes, typographies, components)
- Replace fonts that you don't want to end into Penpot (it could be a defect on a Figma document you cannot edit)
- Process multiple synchronizations in 1 command

Please refer to the "Frequently Asked Questions" or to the commands documentation with `npx figpot --help`.

## Design tokens

Since `v2`, Figma variables are no longer materialised as Penpot library colors, they become **Penpot design tokens** instead. Since Figma's variables can apply **per frame** and Penpot's design tokens apply **per document**: the two models are not fully compatible.

To keep the synchronized file faithful to what Figma rendered, `figpot` translates each Figma variable into a Penpot token, grouped per collection mode into a token set, and does not enable any token set or theme by default.

Due to this, our advices would be:

1. If you intend to make the Penpot file a mirror of the Figma's one, never enable any token set (not even once)
2. If you are migrating to Penpot, feel free to enable token sets and if the new design mismatches Figma's version, just adapt directly the Penpot file

## Prototypes

Figma prototype interactions and flows are transferred to Penpot. Only top-level frames (directly on a page or inside a section) are shown as screens in the Penpot view mode, as in Figma, other boards are hidden from it unless an interaction or a flow leads to them.

Some Figma features have no Penpot equivalent. They are approximated or ignored, and a summary is displayed at the end of the transformation:

- Component variant changes (interactive components), "scroll to" actions, variables and conditions are ignored
- Keyboard triggers are ignored, the "drag" and "mouse up" ones become clicks, and the delay of "mouse enter" and "mouse leave" triggers is ignored
- Smart animate becomes a dissolve, and the "back" and spring easings their closest Penpot easing
- The Figma API does not give the overlay settings of frames, so overlays are centered, without background and not closed when clicking outside them, unless their position is manual (adjust them in Penpot if needed)
- A "swap" from an overlay closes it and opens the destination as a new overlay, from a screen it navigates (kept in the history)
- "While hovering" and "while pressing" navigations do not go back when the hover or the press ends (overlays do)
- Sticky layers scroll with the screen, and the content overflowing a frame cannot be scrolled

## Frequently Asked Questions

### Some library variables are missing (aliases dropped, modes without values)?

The Figma REST API (`GET /v1/files/:key/variables/local`) only describes the library variables a file binds directly to some nodes. It leaves out the library collections the file only sets a mode of, and the variables its aliases point to. This is not a plan limitation: the REST API only gives more if you can open the library files themselves (a `403 You don't have permission` on `GET /v1/components/:key` means you cannot). This is typical of a `.fig` imported without access to its libraries.

The Figma file still keeps a copy of those variables, which the Plugin API can read. To export them:

1. Get the plugin folder (the 3 files of [`figma-plugins/variables-export`](./figma-plugins/variables-export)) with `npx degit betagouv/figpot/figma-plugins/variables-export figpot-variables-export`, or from the whole repository archive (`Code > Download ZIP` on GitHub)
2. In the Figma desktop app, open the file, then `Plugins > Development > Import plugin from manifest…` and pick `manifest.json` from that folder
3. Run `Plugins > Development > figpot variables export`, which downloads `<file name>.variables.json` (a few MB for a big design system)
4. Synchronize with `--extra-variables <figmaId>:/path/to/<file name>.variables.json` (repeat it for each document concerned): these variables complete the REST ones (the REST ones win on common ids)

Run the export again when the libraries change.

### What the difference between parameters `-d` and `-l`?

- `-d` stands for a document to synchronize into Penpot
- `-l` stands for a library used by a document to properly reference the source definition (so optional, but helpful in practice)

You may ask why not passing all Figma files as documents instead of libraries... **But marking an assets file as "document" will perform a full synchronization, whereas having it as a "library" is just making sure to reference components and styles belonging to it.** It's useful in case someone in your team handles the synchronization of let's say a design system, and you just want to target this as a library because your only interest is fully synchronizing your own application file.

### Some Figma information seems lost during the transfer?

Make sure the Figma file you try to synchronize is in one of your workspace, otherwise the Figma access token won't be able to retrieve extra information like components or styles for colors and typographies.

Penpot does not support negative gaps in layouts (used in Figma to make items overlap), they are set to 0 like Penpot does when applying a token, so those items are spaced out once Penpot lays them out again.

It's also possible either this plugin does not implement the conversion yet, or that Penpot does not support this feature. In both cases, you are welcome to open an issue on the appropriate repository.

### What is the purpose of the hydratation step?

"Hydratation" in the context of `figpot` is when we use a browser to have the Penpot file ready to use.

In fact, our core library is transforming and giving all the Figma information to Penpot but the latter relies on a few operations that only happen when the document is open into a browser:

- It gives each paragraph part a graphical position that cannot be inferred from the Figma data
- It recalculates the size of auto-sized texts with the browser font metrics (that may differ from Figma ones, for example a text wrapping on more lines), and so the layouts containing them

So, at the end of a synchronization of "raw data", we hydrate the Penpot file by opening a hidden browser that will wait for those operations to be done on all pages. The new Penpot render engine is forced during this step, whatever your profile preference.

There are 2 drawbacks to this:

- It requires us to ask for your Penpot credentials (the API access token cannot be used to load the user interface)
- It is more compute-intensive (due to running a browser while rendering the entire Penpot file)

You can skip this final step with `--no-hydrate`, but you have to keep in mind the first user going onto the file inside his own browser may have to wait a few minutes the time the file is completly ready (depending on how big the file is). And in case the first user is a visitor through a link to share, this one won't see the exact result despite waiting because he has no rights for his file fetching to update the file.

_Note: hydratation pushes updates to Penpot only when changes have been performed, most of the time this should be quick for a stable file._

### How to easily save `mapping.json` across synchronizations?

If you are doing this from your own computer, in most cases you have nothing to do since the file is already persisted on the storage. If you cannot allow losing bindings you can go a step further by managing backups of this file:

- Either with a manual backup (copy to an external storage)
- Or by tracking the file with a Cloud storage service (Google Drive, etc.)
- Or by using a Git repository

Since we already rely on Git to develop this library, we chose to provide a helper for Git repositories.

The idea is that if you run `figpot` from a cloned repository, you are able to use the parameter `--sync-mapping-with-git` so it fetches the latest commits before starting, and it pushes the mapping file to the current branch once modified.

**Please have a look at [`penpot-dsfr`](https://github.com/betagouv/penpot-dsfr) to see how a dedicated repository is used to regularly synchronize a few files from Figma to Penpot.** Their use case is to effortlessly maintain a Penpot version of their design system from Figma.

_Note: the file is pushed before updating the Penpot file. This way, in case of a partial update due to a failure, it prevents losing bindings already on the Penpot file and starting from scratch again._

### What if Penpot is laggy or crashing after synchronization?

In you are in the case where Penpot lags so much that's unusable:

- Either you have too few memory available
- Or the Figma file size is over what Penpot can handle

First of all, remember that Penpot keeps evolving and is yet not as optimized as Figma can be. They are aware of people being able to use files onto Figma but not onto Penpot. They are currently rebuilding the rendering engine to improve this.

In the meantime, `figpot` provides a way to exclude elements from the Figma file like `--exclude-page-pattern` and `--exclude-node-pattern`. This can be helpful to reduce the number of elements to push to Penpot.

An example of application would be:

> My team has a design system with light and dark themes into 1 Figma file, Penpot cannot handle this, so to make it usable into Penpot we decided to exclude all dark elements from the file. It has reduced by 2 the number of elements.

### How to make big files not crashing `figpot`?

Your memory needs to handle both Figma and Penpot trees at the same time to compare them. Even if the library optimizes some operations, this is the greedy operation that cannot be much optimized and that totally depends on the memory capacity.

If you encounter issues like `JavaScript heap out of memory`, try to:

- Close any other application
- Make sure the command you run is not trying to synchronize multiple files at once
- Run the command on a computer with more memory (8GB or 16GB should be sufficient)
- Filter some nodes from the Figma file (they will be skipped)

### How to synchronize multiple Figma files while keeping their components references between each other?

`figpot` supports cross-file component, color and typography references via two mechanisms to automatically wires them:

1. Pass multiple Figma files in a single command using repeated `-d figmaId` flags
2. For Figma libraries you do _not_ want to re-sync each time (e.g. a stable design system), declare them as libraries once with `-l figmaId`

Example:

```shell
# Two co-synced files, where "consumer" uses components from "designSystem"
figpot document synchronize \
  -d <figmaDesignSystem>:<penpotDesignSystem> \
  -d <figmaConsumer>:<penpotConsumer>

# Only sync the consumer, but keep cross-file references to the existing design-system file
figpot document synchronize \
  -d <figmaConsumer>:<penpotConsumer> \
  -l <figmaDesignSystem>:<penpotDesignSystem>
```

Whenever `figpot` discovers a referenced Figma library that is neither passed via `-d` nor `-l`, it prompts you with three choices: pick an existing Penpot file to bind to, skip referencing this library (useful if your Figma token has no access to the source), or stop the run so you can synchronize that library first. The "stop" option does _not_ trigger a recursive auto-sync. The latter choice is to keep you in control of how deep the cascade goes because a new document to sync may imply a large tree of nested documents. Also if you don't care about al cross-file references, pass `--skip-libraries`.

_The Penpot-side IDs for components, color styles and text styles are deterministic, so cross-file bindings stay stable across re-syncs even if the local `mapping.json` is lost or even if it was done by someone else._

### How to manage Penpot error `referential-integrity`?

When pushing modifications to Penpot we have to chunk them in multiple requests due to their server maximum constraints. For each request Penpot servers will take the entire file state and check its validity (which makes sense), but unfortunately since the release of variants inside Penpot, we have operations in a chunk that may need some others in a following chunk. For this, the server will throw an error about integrity issue.

We did not find for now an ordering of operations that is passing 100% of the time for huge files with variants. So if you are also facing this, we provide the parameter `--no-server-validation` to ask the Penpot server to not check for integrity. When synchronizing on a brand new Penpot file, there is no risk using it.

Note you can omit using this parameter after a first complete synchronization, because probably your next differences to push won't trigger integrity failure due to interconnected operations.

After a synchronization done with `--no-server-validation`, it's worth checking everything went fine and the Penpot file is in a valid state:

1. Rerun the synchronization without this parameter (adding `--use-cached-figma-data` avoids fetching Figma again). It should report no difference, which confirms the Penpot file matches the Figma one
2. But with no difference nothing is sent, so the Penpot server validates nothing. For a quick validation of the whole file, you can send through the Penpot API an `update-file` request with `skipValidate: false` and a change having no effect on each page, for example `{"type": "mod-obj", "id": "00000000-0000-0000-0000-000000000000", "pageId": "<page ID>", "operations": [{"type": "assign", "value": {"r1": 0, "r2": 0, "r3": 0, "r4": 0}}]}` (the page root frame radius, which is always 0). The server then checks the pages concerned and lists the issues if any. For huge files, send a few pages per request so each one is processed in time

### How to create a file too big to be pushed through the API?

Each update through the Penpot API makes the server load and check the whole file, so the bigger the file the slower each request, until the server (or its proxy) gives up. For the first transfer of a huge file you can instead generate a Penpot file (`.penpot`) and import it, the server then builds the file in one go:

```shell
figpot document export \
  -d <figmaId> \
  -l <figmaLibraryId>:<penpotLibraryId> \
  -p <penpotProjectId> \
  -o my-file.penpot \
  --import
```

- `-p` is the Penpot project the file is meant for: its team fonts are used, and with `--import` the file is imported into it (without `--import` you can import `-o` yourself from the Penpot interface)
- The import creates new Penpot files (the identifier of an existing file cannot be kept), their identifiers are displayed at the end so you can synchronize them later as usual with `-d <figmaId>:<newPenpotId>`, the mapping being moved to them
- Libraries passed with `-l` are linked at import if the destination team has exactly one shared file with the same name, and several `-d` are written into the same `.penpot` keeping the links between them (a file used by another one is shared, use `--shared` to share all of them)
- Images are included into the `.penpot`, but Penpot gives them new identifiers at import so the next synchronization uploads them again

Note that Penpot also limits imports (since v2.19, by default 500,000 elements and 500 MiB of content once decompressed). For files that big, excluding some nodes is still needed.

### How to redirect a Figma font to a different Penpot font?

Use `--replace-font-pattern`. The syntax is `'<regex>:<family>[:<weight>[:<normal|italic>]]'`:

- the `<regex>` is tested against both the Figma `fontFamily` AND `fontPostScriptName`, so you can target either side (Figma sometimes exposes the variant name only via the PostScript field)
- the `<family>` replaces the Figma `fontFamily`
- the optional `<weight>` forces the `fontWeight` on match — useful for single-weight Figma variants (e.g. `Arial-Black` at 900) that need to land on a Penpot font registered at a different weight (e.g. `Arial Black` at 400)
- the optional `<normal|italic>` forces the style on match

Examples:

```shell
# Straight family replacement
--replace-font-pattern "^Arial:Helvetica"

# Redirect the Figma "Arial-Black" PostScript variant to Penpot's separately-registered "Arial Black" font at weight 400, normal style
--replace-font-pattern "^Arial-Black$:Arial Black:400:normal"
```

### How to avoid Figma rate limits while iterating?

The Figma retriever fetches document tree (`/v1/files/{key}?geometry=paths`) that is expensive and can throw a `429 Rate limit exceeded` error since the endpoint is rate-limited. During debugging or when iterating on Penpot-side changes, the Figma data rarely needs to be refetched between runs.

Starting in 2026, Figma tightened this further by introducing **monthly caps** on the most expensive endpoints for some plan tiers (see [Figma's rate limits documentation](https://developers.figma.com/docs/rest-api/rate-limits/)). Once the monthly cap is hit, the `Retry-After` value Figma returns can be several days long — waiting it out is usually not practical.

You can pass `--use-cached-figma-data` on `synchronize` to reuse the previously saved Figma data (tree, colors, typographies) instead of calling Figma again. If any of those cache files is missing, the flag is ignored and a fresh fetch is performed.

### How to set up a recurrent synchronization?

This library is not intended to do real time synchronization, and usually almost real time synchronization is not even needed.

Trying to synchronize often has no data integrity impact, but it consumes a lot of ressources for nothing if your file is quite stable (fetching, transforming, comparing...). So at first we advise running the synchronization manually, and if you make changes regularly, to run it twice a week through CI/CD automation.

### What is the difference with `penpot-exporter-figma-plugin`?

[penpot-exporter-figma-plugin](https://github.com/penpot/penpot-exporter-figma-plugin) is a Figma plugin that allows exporting an archive containing converted information as Penpot format, that you need to import into Penpot then.

This project has been started before `figpot` but it didn't fulfill some use cases at that time. As of today some are still true:

- It requires a manual intervention from the user _(despite browser actions can be automated, it would have not solved following issues)_
- There is no incremental logic, so an export will always result into a new Penpot file
- It requires Figma to be launched either into a browser or Figma Desktop, reducing by default your available memory to perform all the conversion calculation (possibly resulting in a crash for medium-sized files)
- For Figma files with a huge amount of elements, it may reach browser limits (resulting in a crash too)

All those "cons" are due to limitations being a Figma plugin, **for my initial use cases**. Their plugin is definitely great in case you have tiny files to transfer just once, without dealing with `npx` or `npm` (it's complementary, using a different strategy of synchronization). And to be fair, I reused a great part of their transformers (which saved me time, and fortunately both libraries can benefit from the other one improvements).

### Why `mapping.json` keeps growing despite deleting elements?

By default all file mappings done in the past are kept so:

- in case of a deletion mistake on Figma followed by a rollback of the data, the Penpot file will continue to be stable
- it allows testing different `figpot` exclude settings without loosing the bindings

If the mapping has grown a lot (for example after excluding a large part of a file for good), pass `--prune-mapping` to remove the entries of the Figma nodes no longer synchronized (deleted, excluded...). If one of these nodes comes back later, it will be created again on Penpot with a new identifier, so anything referring to the previous shape will lose it.

## Contribute

If you didn't face a specific issue but you are willing to help, please have a look at the reported issues https://github.com/betagouv/figpot/issues. I will do my best to address your work, but keep in mind the maintenance of this project is in my spare time or on the time of other contributors.

### Setup

Make sure to use a Node.js version aligned with one specified into `.nvmrc`. Then:

```shell
npm install
npm run setup
cp .env.model .env.local
```

The Figma and Penpot API clients (`src/clients/figma` and `src/clients/penpot`) are generated from their OpenAPI specifications committed into `src/clients/specs` (see `openapi-ts.config.ts`), they must not be modified by hand: our own settings are applied at runtime from `src/clients/workaround.ts`. Since their SaaS APIs evolve all the time, the CI warns when the committed specifications are outdated, then run `npm run client:update` to download them and regenerate the clients, the types check will tell if our logic has to be adjusted.

Open `.env.local` and fill it with information as for a normal library usage. Then you are able to run:

```shell
npm run cli document synchronize --- -d CptbnRHeDv3pzOai91abcd
```

**Do not use the default Penpot production instance (`https://design.penpot.app/`) while developing!** It would consume their resources whereas they allow anyone to play inside their staging environment `https://design.penpot.dev/` (this can be configured through the environment variable `PENPOT_BASE_URL`). _Also it's possible to use your own local Penpot instance but I feel it's overkill if you are not facing a mysterious issue you have to debug (see https://help.penpot.app/technical-guide/getting-started/#install-with-docker)._

### Unit testing

A lot of tests are missing in the current version but you may find some that can be run with:

```shell
npm run jest --- --ci --passWithNoTests "./src/features/document.spec.ts"
```

It would be great while contributing to mimic what's done inside `document.spec.ts` with the input tree and the output tree to confirm what you are developing or fixing is working. Don't forget to share the Figma file you based your work on (either with a public link or with a Figma binary export), it allows us to reproduce it on own hand.

### Local testing in another folder

If you want to improve `figpot` and test it in a specific folder of your computer the easiest is:

1. In your local `figpot` repository, run `npm link` and then `npm run dev` to compile the package and watch for any change (use `npm run build` to disable watching)
2. Wherever you want on your computer you should be able to run `figpot document synchronize...` _(if `figpot` command if not found, maybe you are missing the Node.js binaries folder in your `PATH` environment variable)_

### Debugging

All steps are independents and require passing the values by files to be easily debuggued or to be partially replayed in case of memory error. _(It has a negative impact of reloading values but it helped me dealing with huge files and debugging the synchronization. A toggle to disable this could be added for sure)_

If needed, you can reproduce a full `npm run cli document synchronize ...` command by doing in the same order:

1. `npm run cli document debug retrieve ...`
2. `npm run cli document debug transform ...`
3. `npm run cli document debug compare ...`
4. `npm run cli document debug set ...`
5. `npm run cli document hydrate ...`

### Release

Releases are automatic: each push on `main` runs [semantic-release](https://github.com/semantic-release/semantic-release) from the `release` job of the CI (once the checks passed), it deduces the new version from the [conventional commits](https://www.conventionalcommits.org/) since the last release (`fix` for a patch, `feat` for a minor, a `!` or a `BREAKING CHANGE` footer for a major), then it publishes the package on npm and creates the GitHub release.

The package is published through npm [trusted publishing](https://docs.npmjs.com/trusted-publishers): there is no token to store or renew, GitHub Actions authenticates to npm with OIDC and the package provenance is attested. Since anyone allowed to push into the GitHub repository could otherwise run a workflow publishing the package, the publication is restricted to the `main` branch. It requires to configure once:

1. On GitHub, inside the repository settings under `Environments`, create the `npm-release` environment (before the first release, otherwise GitHub creates it without any restriction) with `Deployment branches and tags` restricted to the `main` branch. Optionally, add `Required reviewers` to approve each release manually.
2. On npmjs.com, inside the package settings under `Trusted publisher`, choose `GitHub Actions` with `betagouv` as organization, `figpot` as repository, `ci.yml` as workflow filename and `npm-release` as environment, so npm only accepts a publication coming from a job of this environment. As allowed actions, enable publishing directly (semantic-release runs `npm publish`, it does not support `npm stage publish`) but not managing dist-tags (only used for prerelease or maintenance channels we do not have). To approve each release manually, prefer the `Required reviewers` of the GitHub environment: it holds the whole release job, so the Git tag and the GitHub release are not created before the approval either.
3. Still inside the package settings on npmjs.com, under `Publishing access`, choose `Require two-factor authentication and disallow tokens`, so no access token can publish the package anymore (only the trusted publishing can).
4. On GitHub, protect the `main` branch (pull request with an approval required before merging), since whatever the publishing method, anyone able to push into `main` is able to release.

[build-img]: https://github.com/betagouv/figpot/actions/workflows/ci.yml/badge.svg?branch=main
[build-url]: https://github.com/betagouv/figpot/actions/workflows/ci.yml
[downloads-img]: https://img.shields.io/npm/dt/figpot
[downloads-url]: https://www.npmtrends.com/figpot
[npm-img]: https://img.shields.io/npm/v/figpot
[npm-url]: https://www.npmjs.com/package/figpot
[issues-img]: https://img.shields.io/github/issues/betagouv/figpot
[issues-url]: https://github.com/betagouv/figpot/issues
[semantic-release-img]: https://img.shields.io/badge/%20%20%F0%9F%93%A6%F0%9F%9A%80-semantic--release-e10079.svg
[semantic-release-url]: https://github.com/semantic-release/semantic-release
[commitizen-img]: https://img.shields.io/badge/commitizen-friendly-brightgreen.svg
[commitizen-url]: http://commitizen.github.io/cz-cli/
