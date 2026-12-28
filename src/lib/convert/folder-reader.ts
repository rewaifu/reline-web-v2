import * as v from "valibot";
import type { FromPure, ToPure } from "~/lib/nodes/types";
import { folderReaderOptionsSchema } from "~/types/options";
import { ReaderNodeMode, PureNodeType } from "~/types/enums";

// `unarchive: true` is a UI flag of the reader: it spawns one Unarchive
// preprocessor for the same folder and makes the reader recursive, since every
// archive lands in a subfolder. The serialized reader itself never carries the
// flag; ownership is recorded in `meta.parents` by uid.

/** A folder as its name: a path picked from the list ends with a slash, and
 * `/raws/ch01/` is the same folder as `/raws/ch01`. */
export const trimSlash = (path: string): string =>
  path.replace(/(?<=.)[/\\]+$/u, "");

export const convertFolderReaderToPure: ToPure = (node, { preprocess }) => {
  const { unarchive, ...pureOptions } = v.parse(
    folderReaderOptionsSchema,
    node.options,
  );
  if (unarchive) {
    pureOptions.recursive = true;
    preprocess.push({
      type: PureNodeType.UNARCHIVE,
      options: { path: trimSlash(pureOptions.path) },
      meta: node.uid ? { parents: [node.uid] } : undefined,
    });
  }
  return [{ type: PureNodeType.FOLDER_READER, options: pureOptions }];
};

// Import: the serialized reader has no `unarchive` flag — it is derived from
// the preprocess section (an unarchive node for the same base path).
const readerImportSchema = v.object({
  path: v.string(),
  mode: v.picklist(Object.values(ReaderNodeMode)),
  recursive: v.boolean(),
});

export const convertFolderReaderToStack: FromPure = (node, ctx) => {
  const parsed = v.parse(readerImportSchema, node.options);
  return {
    ...parsed,
    unarchive: ctx.unarchivedPaths.has(trimSlash(parsed.path)),
  };
};
