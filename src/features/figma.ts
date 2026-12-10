import { checkbox, input, select } from '@inquirer/prompts';
import { createHash } from 'crypto';

import {
  Component,
  Effect,
  ErrorResponsePayloadWithErrorBoolean,
  GetFileNodesResponse,
  GetFileResponse,
  GetImagesResponse,
  GetLocalVariablesResponse,
  LocalVariable,
  Paint,
  RGBA,
  Style,
  SubcanvasNode,
  TypeStyle,
  VariableAlias,
  getComponent,
  getFile,
  getFileComponents,
  getFileMeta,
  getFileNodes,
  getFileStyles,
  getImages,
  getLocalVariables,
  getProjectFiles,
  getStyle,
  getTeamProjects,
} from '@figpot/src/clients/figma';
import { readBigJsonResponse, streamedResponse } from '@figpot/src/clients/workaround';
import { DocumentOptionsType, ExcludePatternsType, ReplaceFontPatternType } from '@figpot/src/features/document';
import { MainCopies, buildMainCopies } from '@figpot/src/features/mainCopies';
import { translateFontStyle } from '@figpot/src/features/translators/text/properties/translateFontStyle';
import { translateFontWeight } from '@figpot/src/features/translators/text/properties/translateFontWeight';
import { translateScope } from '@figpot/src/features/translators/tokens/translateScope';
import type { FigmaVariablesData } from '@figpot/src/features/translators/tokens/translateTokens';
import { workaroundAssert as assert } from '@figpot/src/utils/assert';
import { sleep } from '@figpot/src/utils/sleep';

export type FigmaDefinedTypography = {
  id: LocalVariable['id'];
  key: LocalVariable['key'];
  name: LocalVariable['name'];
  description: LocalVariable['description'];
  value: TypeStyle;
};

export type FigmaDefinedColor = {
  id: LocalVariable['id'];
  key: LocalVariable['key'];
  name: LocalVariable['name'];
  description: LocalVariable['description'];
  value?: Paint;
};

export type FigmaDefinedEffectStyle = {
  id: LocalVariable['id'];
  key: LocalVariable['key'];
  name: LocalVariable['name'];
  description: LocalVariable['description'];
  effects: Effect[];
};

export function processDocumentsParametersFromInput(parameters: string[]): DocumentOptionsType[] {
  return parameters.map((parameter) => {
    const parts = parameter.split(':');

    return {
      figmaDocument: parts[0],
      penpotDocument: parts[1], // May be undefined if the user wants a new Penpot document
    };
  });
}

// Figma gateway has a URL length limit, so a long list of IDs passed as a query parameter must be split
// across several requests. `baseUrl` is the request URL without the IDs, used to compute the room left.
// Ref: https://stackoverflow.com/a/40250849/3608410
function chunkIdsForUrlLength(ids: string[], baseUrl: string): string[][] {
  const urlLengthLimitBytes = 8_192;
  const remainingBytesPerRequest = urlLengthLimitBytes - baseUrl.length - 10; // We add a safe margin of 10 in case of specific default adding

  // [IMPORTANT] The generated Figma client encodes all query parameters so we account for that for `:` and `,`
  const delimiterLength = encodeURIComponent(',').length;

  const chunks: string[][] = [[]];
  let currentChunkIndex = 0;
  let currentChunkCount = 0;
  for (const id of ids) {
    const encodedIdLength = encodeURIComponent(id).length;

    // Take into account the `,` delimiter
    if (currentChunkCount + Math.max(chunks[currentChunkIndex].length - 1, 0) * delimiterLength + encodedIdLength > remainingBytesPerRequest) {
      chunks.push([]);
      currentChunkIndex++;
      currentChunkCount = 0;
    }

    chunks[currentChunkIndex].push(id);
    currentChunkCount += encodedIdLength;
  }

  return chunks;
}

export async function retrieveStylesNodes(documentId: string, stylesIds: string[]): Promise<GetFileNodesResponse['nodes']> {
  if (!stylesIds.length) {
    return {};
  }

  const nodes: GetFileNodesResponse['nodes'] = {};

  // Note: styles types `GRID` and `EFFECT` are most of the time a few, so no removing them for retrieval for future use
  const chunks = chunkIdsForUrlLength(stylesIds, `https://api.figma.com/v1/files/${documentId}/nodes?depth=1&ids=`);

  for (const stylesIds of chunks) {
    const { data: response } = await getFileNodes({
      path: { file_key: documentId },
      query: {
        ids: stylesIds.join(','),
        depth: 1, // Should only return styles but just in case...
      },
    });

    // Merge nodes objects
    Object.assign(nodes, response.nodes);
  }

  return nodes;
}

// Figma "text on a path" (TEXT_PATH) has no Penpot equivalent, so each one is rendered as an SVG (glyphs
// outlined) to be rebuilt as a Penpot `path`. Returns a map of node id to the rendered SVG URL.
export async function retrieveTextPathImages(documentId: string, textPathNodeIds: string[]): Promise<GetImagesResponse['images']> {
  const images: GetImagesResponse['images'] = {};

  if (!textPathNodeIds.length) {
    return images;
  }

  const chunks = chunkIdsForUrlLength(
    textPathNodeIds,
    `https://api.figma.com/v1/images/${documentId}?format=svg&svg_outline_text=true&use_absolute_bounds=true&ids=`
  );

  for (const nodeIds of chunks) {
    const { data: response } = await getImages({
      path: { file_key: documentId },
      query: {
        ids: nodeIds.join(','),
        format: 'svg',
        svg_outline_text: true,
        use_absolute_bounds: true,
      },
    });

    // Merge image maps
    Object.assign(images, response.images);
  }

  return images;
}

export async function retrieveVariables(documentId: string): Promise<GetLocalVariablesResponse['meta']> {
  try {
    const { data: localVariablesResult } = await getLocalVariables({ path: { file_key: documentId } });

    return localVariablesResult.meta;
  } catch (error) {
    const body = (error as unknown as any).body as ErrorResponsePayloadWithErrorBoolean;
    const lowerMessage = body.message.toLowerCase();

    if (body.status === 403) {
      if (lowerMessage.includes('file_variables:read')) {
        console.warn(`"file_variables:read" scope is missing from the Figma access token used`);
      } else if (lowerMessage.includes('limited by figma plan')) {
        console.warn(`design tokens won't be transferred since Figma exposes variables through the API only on its Enterprise plan`);
      } else {
        // Figma rephrases scope/plan errors over time; warn generically so a new wording does not silently turn into "no tokens".
        console.warn(`design tokens won't be transferred: Figma returned 403 on variables — ${body.message}`);
      }

      return { variables: {}, variableCollections: {} };
    }

    throw error;
  }
}

// For every remote (library) component referenced in `documentTree`, resolves which Figma file
// publishes it. Returns a map `componentKey -> publisher figma file id`.
//
// `publishersByComponentKey` is an index built by the caller from every co-synced document's
// `remote: false` components: a component that is *local* in some other file X means X is the
// publisher. So when the consumer's remote component shares a key with that index, we know the
// publisher without an API call
export async function retrieveRemoteComponents(
  figmaComponents: Record<string, Component>,
  publishersByComponentKey: Map<string, string> = new Map(),
  skipInferring: boolean = false
): Promise<Record<string, string>> {
  const remoteComponentSourceFiles: Record<string, string> = {};
  const keysToFetch = new Set<string>();

  for (const component of Object.values(figmaComponents)) {
    if (component.remote === true) {
      const coSyncedPublisher = publishersByComponentKey.get(component.key);

      if (coSyncedPublisher !== undefined) {
        remoteComponentSourceFiles[component.key] = coSyncedPublisher;
      } else {
        keysToFetch.add(component.key);
      }
    }
  }

  // Skipping inferring libraries helps saving requests when it's a recurrent command and we have explicitly listed them
  if (skipInferring) {
    if (keysToFetch.size > 0) {
      console.warn(`\nskip searching libraries from the ${keysToFetch.size} remote component key(s), those local instances will remain detached`);
    }

    return remoteComponentSourceFiles;
  }

  let scopeWarningEmitted = false;
  for (const componentKey of keysToFetch) {
    try {
      const { data: result } = await getComponent({ path: { key: componentKey } });

      remoteComponentSourceFiles[componentKey] = result.meta.file_key;
    } catch (error) {
      const body = (error as unknown as { body?: ErrorResponsePayloadWithErrorBoolean }).body;

      if (body?.status === 403 && !scopeWarningEmitted) {
        console.warn(
          `\nsome remote components cannot be read by the Figma access token (status 403): either the token is missing the "Library assets" scope (read-only), or they belong to a file the token cannot access (for example a Community file not duplicated into your workspace, or the original file your libraries were duplicated from, when some instances still point to it instead of your copy: swap them in Figma to the equivalent of your libraries). Their instances cannot be bound`
        );

        scopeWarningEmitted = true;
      } else if (body?.status !== 403) {
        console.warn(`\nthe source file of the remote component "${componentKey}" could not be resolved (it may be unpublished or inaccessible)`);
      }
    }
  }

  return remoteComponentSourceFiles;
}

// The Figma file endpoint does not provide the content of remote mains, whereas detecting swaps inside instances of library
// components requires knowing the copies inside their mains. So the mains of the library components used by a document are
// retrieved (once per component, whatever its number of instances) to index their copies: library Figma file -> copies
// Mains can be big (all their layers are returned), so they are requested by small batches
const mainsPerRequest = 20;

export async function retrieveLibraryMainCopies(remoteComponentSourceFiles: Record<string, string>): Promise<Record<string, MainCopies>> {
  const componentKeysByFile = new Map<string, Set<string>>();
  for (const [componentKey, figmaFile] of Object.entries(remoteComponentSourceFiles)) {
    componentKeysByFile.set(figmaFile, (componentKeysByFile.get(figmaFile) ?? new Set()).add(componentKey));
  }

  const libraryMainCopies: Record<string, MainCopies> = {};

  for (const [figmaFile, componentKeys] of componentKeysByFile) {
    try {
      const { data: publishedComponents } = await getFileComponents({ path: { file_key: figmaFile } });
      const mainIds = publishedComponents.meta.components
        .filter((component) => componentKeys.has(component.key))
        .map((component) => component.node_id);
      const mainCopies: MainCopies = {};

      for (const urlChunk of chunkIdsForUrlLength(mainIds, `https://api.figma.com/v1/files/${figmaFile}/nodes?ids=`)) {
        for (let i = 0; i < urlChunk.length; i += mainsPerRequest) {
          const { data: response } = await getFileNodes({
            path: { file_key: figmaFile },
            query: { ids: urlChunk.slice(i, i + mainsPerRequest).join(',') },
          });

          for (const node of Object.values(response.nodes)) {
            if (node) {
              Object.assign(mainCopies, buildMainCopies(node.document as unknown as SubcanvasNode, node.components));
            }
          }
        }
      }

      libraryMainCopies[figmaFile] = mainCopies;
    } catch (error) {
      console.warn(
        `\nthe mains of the components used from the library "${figmaFile}" cannot be retrieved, swaps inside their instances will not be detected (Penpot may reject or revert them): ${error instanceof Error ? error.message : error}`
      );
    }
  }

  return libraryMainCopies;
}

// Lists every component published by the given Figma file. Cheap way to populate the
// `publishersByComponentKey` index when the user declared a library via `-l/--library`: one call
// returns all (key, file_key) pairs for that library, replacing many `GET /v1/components/:key` fallbacks
export async function retrieveLibraryPublishedComponents(figmaLibraryFileKey: string): Promise<Array<{ key: string; file_key: string }>> {
  try {
    const { data: result } = await getFileComponents({ path: { file_key: figmaLibraryFileKey } });

    return result.meta.components.map((c) => ({ key: c.key, file_key: c.file_key }));
  } catch (error) {
    const body = (error as unknown as { body?: ErrorResponsePayloadWithErrorBoolean }).body;

    if (body?.status === 403) {
      console.warn(
        `the Figma access token cannot list components published by "${figmaLibraryFileKey}" (missing "Library content" or "Library assets" scope?) — figpot will fall back to per-component lookups for this library`
      );
    } else {
      console.warn(`could not list components published by Figma library "${figmaLibraryFileKey}" — figpot will fall back to per-component lookups`);
    }

    return [];
  }
}

// Symmetric to `retrieveRemoteComponents`, but for FILL and TEXT styles
export async function retrieveRemoteStyles(
  figmaStyles: Record<string, Style>,
  publishersByStyleKey: Map<string, string> = new Map(),
  skipInferring: boolean = false
): Promise<Record<string, string>> {
  const remoteStyleSourceFiles: Record<string, string> = {};
  const keysToFetch = new Set<string>();

  for (const style of Object.values(figmaStyles)) {
    // Only FILL and TEXT styles here since EFFECT styles get translated as Penpot shadow tokens and GRID styles are not bound across files in Penpot
    if (style.remote === true && (style.styleType === 'FILL' || style.styleType === 'TEXT')) {
      const coSyncedPublisher = publishersByStyleKey.get(style.key);

      if (coSyncedPublisher !== undefined) {
        remoteStyleSourceFiles[style.key] = coSyncedPublisher;
      } else {
        keysToFetch.add(style.key);
      }
    }
  }

  // Skipping inferring libraries helps saving requests when it's a recurrent command and we have explicitly listed them
  if (skipInferring) {
    if (keysToFetch.size > 0) {
      console.warn(
        `\nskip searching libraries from the ${keysToFetch.size} remote style key(s), those local fills/text will not carry cross-file-references`
      );
    }

    return remoteStyleSourceFiles;
  }

  let scopeWarningEmitted = false;
  for (const styleKey of keysToFetch) {
    try {
      const { data: result } = await getStyle({ path: { key: styleKey } });

      remoteStyleSourceFiles[styleKey] = result.meta.file_key;
    } catch (error) {
      const body = (error as unknown as { body?: ErrorResponsePayloadWithErrorBoolean }).body;

      if (body?.status === 403 && !scopeWarningEmitted) {
        console.warn(
          `\nsome remote styles cannot be read by the Figma access token (status 403): either the token is missing the "Library assets" scope (read-only), or they belong to a file the token cannot access (for example a Community file not duplicated into your workspace, or the original file your libraries were duplicated from, when some layers still point to it instead of your copy: swap them in Figma to the equivalent of your libraries). Their usages cannot be bound`
        );

        scopeWarningEmitted = true;
      } else if (body?.status !== 403) {
        console.warn(`\nthe source file of the remote style "${styleKey}" could not be resolved (it may be unpublished or inaccessible)`);
      }
    }
  }

  return remoteStyleSourceFiles;
}

// Symmetric to `retrieveLibraryPublishedComponents`: one `GET /v1/files/<lib>/styles` call returns
// every (key, file_key) pair the library publishes, front-loading the publisher index so per-key
// fallbacks downstream only fire for unknown libraries
export async function retrieveLibraryPublishedStyles(figmaLibraryFileKey: string): Promise<Array<{ key: string; file_key: string }>> {
  try {
    const { data: result } = await getFileStyles({ path: { file_key: figmaLibraryFileKey } });
    return result.meta.styles.map((s) => ({ key: s.key, file_key: s.file_key }));
  } catch (error) {
    const body = (error as unknown as { body?: ErrorResponsePayloadWithErrorBoolean }).body;
    if (body?.status === 403) {
      console.warn(
        `the Figma access token cannot list styles published by "${figmaLibraryFileKey}" (missing "Library content" or "Library assets" scope?) — figpot will fall back to per-style lookups for this library`
      );
    } else {
      console.warn(`could not list styles published by Figma library "${figmaLibraryFileKey}" — figpot will fall back to per-style lookups`);
    }
    return [];
  }
}

// Fetches Figma file metadata (name + role + editorType) — used to give meaningful diagnostics
// when the heavy `GET /v1/files/:key` export fails with 403 "File not exportable" (which
// fires both for non-Design file types AND for viewer-only roles, with the same opaque message)
export type FigmaFileAccessInfo = { name?: string; role?: string; editorType?: string };

// Explicit per-sync cache that callers thread in to deduplicate `GET /v1/files/:key/meta` calls
// across the multiple code paths that ask for a file's name or access info (prompts, error catches,
// library binding flow). Holds promises so concurrent callers share the same in-flight request and
// remembers which keys we've already warned about so duplicate emit is suppressed
export class FigmaFileMetaCache {
  private readonly promises = new Map<string, Promise<FigmaFileAccessInfo>>();
  private readonly warnedKeys = new Set<string>();

  load(fileKey: string): Promise<FigmaFileAccessInfo> {
    const existing = this.promises.get(fileKey);
    if (existing) return existing;
    const p = (async () => {
      const { data: result } = await getFileMeta({ path: { file_key: fileKey } });
      return { name: result.file.name, role: result.file.role, editorType: result.file.editorType };
    })();
    this.promises.set(fileKey, p);
    // Do not remember failures, a transient error (rate limit...) would otherwise hide the metadata for the rest of the run
    p.catch(() => this.promises.delete(fileKey));
    return p;
  }

  markWarned(fileKey: string): boolean {
    if (this.warnedKeys.has(fileKey)) return false;
    this.warnedKeys.add(fileKey);
    return true;
  }
}

export async function retrieveFigmaFileAccessInfo(cache: FigmaFileMetaCache, fileKey: string): Promise<FigmaFileAccessInfo | undefined> {
  try {
    return await cache.load(fileKey);
  } catch {
    return undefined;
  }
}

// Fetches just the Figma file's display name via `GET /v1/files/:key/meta`. Used by interactive
// prompts so the user can recognise an unbound library by name instead of just an opaque file id.
// Cheap call (no tree); returns `undefined` on access errors so callers can fall back to the id
export async function retrieveFigmaFileName(cache: FigmaFileMetaCache, fileKey: string): Promise<string | undefined> {
  try {
    const meta = await cache.load(fileKey);
    return meta.name;
  } catch (error) {
    if (cache.markWarned(fileKey)) {
      const body = (error as unknown as { body?: ErrorResponsePayloadWithErrorBoolean }).body;
      if (body?.status === 403) {
        // Library files often live on a different team or are shared via "library link" only —
        // those grant component-level access but not direct file-metadata access via the REST API
        console.warn(
          `Cannot fetch Figma metadata for "${fileKey}" — the access token does not have permission to read the file (status 403). For library files this is expected when the library is shared as "library link" but not as a regular file. For your own files, make sure the token's "File metadata" scope is enabled and the file is accessible to the token's owner`
        );
      } else if (body?.status === 404) {
        console.warn(`Cannot fetch Figma metadata for "${fileKey}" — the file does not exist or is no longer accessible (status 404)`);
      } else {
        console.warn(`Cannot fetch Figma metadata for "${fileKey}" — ${body?.message ?? (error as Error).message ?? 'unknown error'}`);
      }
    }

    return undefined;
  }
}

export function mergeStylesColors(colors: FigmaDefinedColor[], documentTree: GetFileResponse, stylesNodes: GetFileNodesResponse['nodes']) {
  for (const [, styleNode] of Object.entries(stylesNodes)) {
    if (documentTree.styles[styleNode.document.id]?.styleType === 'FILL' && styleNode.document.type === 'RECTANGLE') {
      // A Figma style can contains multiple colors so we have to split them to fit with the Penpot logic of "1 style = 1 color"
      const baseKey = documentTree.styles[styleNode.document.id].key;
      const multiPaint = styleNode.document.fills.length > 1;

      for (let i = 0; i < styleNode.document.fills.length; i++) {
        colors.push({
          id: multiPaint ? `${styleNode.document.id}_${i}` : styleNode.document.id, // Add a suffix to differentiate them if needed
          key: multiPaint ? `${baseKey}_${i}` : baseKey,
          name: multiPaint ? `${documentTree.styles[styleNode.document.id].name} ${i + 1}` : documentTree.styles[styleNode.document.id].name,
          description: documentTree.styles[styleNode.document.id].description,
          value: styleNode.document.fills[i],
        });
      }
    }
  }
}

export function extractStylesTypographies(documentTree: GetFileResponse, stylesNodes: GetFileNodesResponse['nodes']): FigmaDefinedTypography[] {
  const typographies: FigmaDefinedTypography[] = [];

  for (const [, styleNode] of Object.entries(stylesNodes)) {
    if (documentTree.styles[styleNode.document.id]?.styleType === 'TEXT' && styleNode.document.type === 'TEXT') {
      typographies.push({
        id: styleNode.document.id,
        key: documentTree.styles[styleNode.document.id].key,
        name: documentTree.styles[styleNode.document.id].name,
        description: documentTree.styles[styleNode.document.id].description,
        value: styleNode.document.style,
      });
    }
  }

  return typographies;
}

export function extractStylesEffects(documentTree: GetFileResponse, stylesNodes: GetFileNodesResponse['nodes']): FigmaDefinedEffectStyle[] {
  const effectStyles: FigmaDefinedEffectStyle[] = [];

  for (const [, styleNode] of Object.entries(stylesNodes)) {
    const style = documentTree.styles[styleNode.document.id];

    if (style?.styleType === 'EFFECT' && 'effects' in styleNode.document) {
      effectStyles.push({
        id: styleNode.document.id,
        key: style.key,
        name: style.name,
        description: style.description,
        effects: styleNode.document.effects,
      });
    }
  }

  return effectStyles;
}

export function countNestedTreeElements(figmaNode: SubcanvasNode): number {
  let childrenCount = 0;

  // Deep parse
  if ('children' in figmaNode) {
    childrenCount += figmaNode.children.length;

    for (const childNode of figmaNode.children) {
      childrenCount += countNestedTreeElements(childNode);
    }
  }

  return childrenCount;
}

export function countTotalElements(tree: GetFileResponse, colors: FigmaDefinedColor[], typographies: FigmaDefinedTypography[]): number {
  let treeCount = tree.document.children.length;

  for (const canvas of tree.document.children) {
    treeCount += canvas.children.length;

    for (const node of canvas.children) {
      treeCount += countNestedTreeElements(node);
    }
  }

  return treeCount + colors.length + typographies.length;
}

export function computeTextPathContentHash(node: SubcanvasNode): string {
  const textPathProps = node as Partial<{
    characters: string;
    style: unknown;
    characterStyleOverrides: unknown;
    styleOverrideTable: unknown;
    absoluteBoundingBox: { width?: number; height?: number };
  }>;

  const visualInputs = {
    characters: textPathProps.characters,
    style: textPathProps.style,
    characterStyleOverrides: textPathProps.characterStyleOverrides,
    styleOverrideTable: textPathProps.styleOverrideTable,
    // Resizing the shape changes the path the text follows (and so the wrap/curve of the glyphs)
    width: textPathProps.absoluteBoundingBox?.width,
    height: textPathProps.absoluteBoundingBox?.height,
  };

  return createHash('sha256').update(JSON.stringify(visualInputs)).digest('hex').slice(0, 12);
}

export type TextPathRef = { nodeId: string; hash: string };

export function collectTextPathRefs(tree: GetFileResponse): TextPathRef[] {
  const refs: TextPathRef[] = [];

  function deepCollect(figmaNode: SubcanvasNode) {
    if (figmaNode.type === 'TEXT_PATH') {
      // A non-empty `fillGeometry` means the Figma API corrupted this TEXT_PATH: it returns the path circle
      // instead of the outlined text. Its SVG render is meaningless, so we neither fetch nor cache it (the
      // transform step skips such nodes too) — that way a missing local SVG always means "nothing usable".
      if (!figmaNode.fillGeometry || figmaNode.fillGeometry.length === 0) {
        refs.push({ nodeId: figmaNode.id, hash: computeTextPathContentHash(figmaNode) });
      }
    }

    if ('children' in figmaNode) {
      for (const childNode of figmaNode.children) {
        deepCollect(childNode);
      }
    }
  }

  for (const canvas of tree.document.children) {
    for (const node of canvas.children) {
      deepCollect(node);
    }
  }

  return refs;
}

// Style names of each weight (as Figma names them, without spaces), read back by `translateFontWeight` and `extractFontFamilySuffix`
const FONT_WEIGHT_POST_SCRIPT_SUFFIX: Record<number, { normal: string; italic: string }> = {
  100: { normal: 'Thin', italic: 'ThinItalic' },
  200: { normal: 'ExtraLight', italic: 'ExtraLightItalic' },
  300: { normal: 'Light', italic: 'LightItalic' },
  400: { normal: 'Regular', italic: 'Italic' },
  500: { normal: 'Medium', italic: 'MediumItalic' },
  600: { normal: 'SemiBold', italic: 'SemiBoldItalic' },
  700: { normal: 'Bold', italic: 'BoldItalic' },
  800: { normal: 'ExtraBold', italic: 'ExtraBoldItalic' },
  900: { normal: 'Black', italic: 'BlackItalic' },
};

export function patchFontFamily(fontSettings: TypeStyle, replaceFontPatterns: ReplaceFontPatternType[]) {
  if (!fontSettings.fontFamily) {
    return;
  }

  for (const replaceFontPattern of replaceFontPatterns) {
    // Test against both fontFamily and fontPostScriptName so users can target either side (Figma sometimes exposes the variant name only via the PostScript field)
    const matchesFamily = replaceFontPattern.search.test(fontSettings.fontFamily);
    const matchesPostScript = !!fontSettings.fontPostScriptName && replaceFontPattern.search.test(fontSettings.fontPostScriptName);
    if (!matchesFamily && !matchesPostScript) {
      continue;
    }

    fontSettings.fontFamily = replaceFontPattern.set;

    // Allow forcing a weight/style so a Figma single-weight variant (e.g. "Arial-Black" at 900) can land on a differently-registered Penpot font (e.g. "Arial Black" at 400)
    if (replaceFontPattern.setWeight !== undefined || replaceFontPattern.setStyle !== undefined) {
      // Read before rewriting the style name, which may be the only italic hint when Figma does not set `italic`
      const style = replaceFontPattern.setStyle ?? translateFontStyle(fontSettings);
      const weight = replaceFontPattern.setWeight ?? Number(translateFontWeight(fontSettings));
      // `translateFontWeight` reads the style name first, then the PostScript suffix, so both are rewritten to match the forced weight and style
      const styleName = FONT_WEIGHT_POST_SCRIPT_SUFFIX[weight]?.[style];

      fontSettings.italic = style === 'italic';
      fontSettings.fontWeight = weight;
      if (styleName) {
        fontSettings.fontStyle = styleName;
        fontSettings.fontPostScriptName = styleName;
      }
    }

    return;
  }
}

/**
 * The REST API only describes the library variables a file binds to some nodes: it misses the library collections a file
 * only sets a mode of and the targets of aliases. The `figma-plugins/variables-export` plugin exports them all (the Plugin
 * API resolves them from the copies the file keeps) in the same format, they complete the REST ones which win on common IDs
 */
export function mergeExtraVariables(variables: FigmaVariablesData, extra: Partial<FigmaVariablesData>): FigmaVariablesData {
  const variableCollections = { ...extra.variableCollections, ...variables.variableCollections };

  // A library collection the REST API describes only lists the variables the file binds, the export lists all of them
  for (const [id, extraCollection] of Object.entries(extra.variableCollections ?? {})) {
    const collection = variables.variableCollections[id];

    if (collection) {
      variableCollections[id] = { ...collection, variableIds: [...new Set([...collection.variableIds, ...extraCollection.variableIds])] };
    }
  }

  return {
    variables: { ...extra.variables, ...variables.variables },
    variableCollections: variableCollections,
  };
}

// The font family variables are redirected like the fonts of the nodes, or applying their tokens in Penpot would set back a
// font it does not have
export function patchVariables(variables: FigmaVariablesData, replaceFontPatterns: ReplaceFontPatternType[]) {
  if (replaceFontPatterns.length === 0) {
    return;
  }

  for (const variable of Object.values(variables.variables)) {
    if (variable.resolvedType !== 'STRING' || !translateScope(variable).includes('fontFamily')) {
      continue;
    }

    for (const [modeId, value] of Object.entries(variable.valuesByMode)) {
      if (typeof value === 'string') {
        const replaceFontPattern = replaceFontPatterns.find((pattern) => pattern.search.test(value));

        if (replaceFontPattern) {
          variable.valuesByMode[modeId] = replaceFontPattern.set;
        }
      }
    }
  }
}

export function patchNestedTreeElements(
  figmaNode: SubcanvasNode,
  excludePatterns: ExcludePatternsType,
  replaceFontPatterns: ReplaceFontPatternType[]
) {
  // Deep parse
  // Note: arrays are browsed the reverse order since modifying it while browsing
  if ('children' in figmaNode) {
    let w = figmaNode.children.length;
    while (w--) {
      if (excludePatterns.nodeNamePatterns && excludePatterns.nodeNamePatterns.some((pattern) => pattern.test(figmaNode.children[w].name))) {
        figmaNode.children.splice(w, 1);
      } else {
        patchNestedTreeElements(figmaNode.children[w], excludePatterns, replaceFontPatterns);
      }
    }
  }

  // Patch the font if needed
  if (figmaNode.type === 'TEXT' && replaceFontPatterns.length > 0) {
    patchFontFamily(figmaNode.style, replaceFontPatterns);

    for (const segmentStyle of Object.values(figmaNode.styleOverrideTable)) {
      patchFontFamily(segmentStyle, replaceFontPatterns);
    }
  }
}

export function patchDocument(
  documentTree: GetFileResponse,
  definedColors: FigmaDefinedColor[],
  definedTypographies: FigmaDefinedTypography[],
  excludePatterns: ExcludePatternsType,
  replaceFontPatterns: ReplaceFontPatternType[]
) {
  // Here we apply `excludePatterns` settings
  // Note: arrays are browsed the reverse order since modifying it while browsing
  let v = documentTree.document.children.length;
  while (v--) {
    const canvas = documentTree.document.children[v];

    if (excludePatterns.pageNamePatterns && excludePatterns.pageNamePatterns.some((pattern) => pattern.test(canvas.name))) {
      documentTree.document.children.splice(v, 1);
    } else {
      let w = canvas.children.length;
      while (w--) {
        if (excludePatterns.nodeNamePatterns && excludePatterns.nodeNamePatterns.some((pattern) => pattern.test(canvas.children[w].name))) {
          canvas.children.splice(w, 1);
        } else {
          patchNestedTreeElements(canvas.children[w], excludePatterns, replaceFontPatterns);
        }
      }
    }
  }

  if (excludePatterns.componentNamePatterns) {
    for (const [componentId, component] of Object.entries(documentTree.components)) {
      if (excludePatterns.componentNamePatterns.some((pattern) => pattern.test(component.name))) {
        delete documentTree.components[componentId];
      }
    }

    for (const [componentSetId, componentSet] of Object.entries(documentTree.componentSets)) {
      if (excludePatterns.componentNamePatterns.some((pattern) => pattern.test(componentSet.name))) {
        delete documentTree.componentSets[componentSetId];
      }
    }
  }

  if (excludePatterns.typographyNamePatterns) {
    let i = definedTypographies.length;
    while (i--) {
      if (excludePatterns.typographyNamePatterns.some((pattern) => pattern.test(definedTypographies[i].name))) {
        definedTypographies.splice(i, 1);
      }
    }
  }

  if (excludePatterns.colorNamePatterns) {
    let u = definedColors.length;
    while (u--) {
      if (excludePatterns.colorNamePatterns.some((pattern) => pattern.test(definedColors[u].name))) {
        definedColors.splice(u, 1);
      }
    }
  }

  // Patch the fonts if needed
  if (replaceFontPatterns.length > 0) {
    for (const definedTypography of definedTypographies) {
      patchFontFamily(definedTypography.value, replaceFontPatterns);
    }
  }
}

const retrieveDocumentAttempts = 3;

// Huge files are hundreds of megabytes and Figma sometimes closes the connection in the middle of the download,
// so only those network failures are retried (API errors like 403 or 429 are thrown directly)
function isInterruptedDownloadError(error: unknown): boolean {
  return error instanceof TypeError && (error.message === 'terminated' || error.message === 'fetch failed');
}

export async function retrieveDocument(documentId: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      const { data } = await getFile({
        path: { file_key: documentId },
        query: {
          geometry: 'paths', // Needed to have all properties into nodes
        },
        ...streamedResponse, // A file can be too big to be parsed as a string
      });

      // TODO: return the metadata

      return await readBigJsonResponse<GetFileResponse>(data, `the Figma document "${documentId}"`);
    } catch (error) {
      if (attempt >= retrieveDocumentAttempts || !isInterruptedDownloadError(error)) {
        throw error;
      }

      console.warn(`the download of the Figma document "${documentId}" has been interrupted, retrying (${attempt}/${retrieveDocumentAttempts - 1})…`);

      await sleep(attempt * 10_000);
    }
  }
}

export async function retrieveDocumentsFromInput(): Promise<string[]> {
  // Teams cannot be gotten so expecting the user to precise it
  const teamId = await input({ message: 'What is the team ID to list the documents from? (you can see it inside the URL once on Figma)' });
  const { data: teamAndProjects } = await getTeamProjects({ path: { team_id: teamId } });

  const projectId = await select({
    message: `Inside the team "${teamAndProjects.name}", select the project to list documents from`,
    choices: teamAndProjects.projects.map((project) => {
      return {
        name: project.name,
        value: project.id,
        description: `(${project.id})`,
      };
    }),
  });

  const project = teamAndProjects.projects.find((p) => p.id === projectId);
  assert(project);

  const { data: projectAndFiles } = await getProjectFiles({ path: { project_id: projectId } });

  const documentsKeys = await checkbox({
    message: `Inside the project "${project.name}", select the documents to synchronize into Penpot`,
    choices: projectAndFiles.files.map((file) => {
      return {
        name: file.name,
        value: file.key,
        description: `(${file.key})`,
      };
    }),
  });

  if (!documentsKeys.length) {
    throw new Error('you should have selected at least a document');
  }

  return documentsKeys;
}
