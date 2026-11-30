import { z } from "zod";
import { editorElementNodeSchema } from "@/features/editor/schemas/editorDocumentSchema";
import {
  containsControlCharacters,
  MAX_PROJECT_NAME_LENGTH,
} from "@/features/project/rules/projectName";
import {
  CURRENT_PROJECT_FORMAT_REVISION,
  CURRENT_PROJECT_FORMAT_VERSION,
  PROJECT_FILE_FORMAT,
  type ProjectFile,
  type ProjectMetadata,
} from "@/features/project/types/projectFile";

/** Project ids: UUIDs today; the pattern also admits future cloud ids. */
export const PROJECT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export const projectMetadataSchema = z.strictObject({
  id: z.string().regex(PROJECT_ID_PATTERN, { message: "invalid project id" }),
  name: z
    .string()
    .max(MAX_PROJECT_NAME_LENGTH)
    .refine((name) => name.trim().length > 0, {
      message: "project name must not be empty",
    })
    .refine((name) => !containsControlCharacters(name), {
      message: "project name must not contain control characters",
    }),
  createdAt: z.iso.datetime({ message: "timestamps must be ISO 8601 UTC" }),
  updatedAt: z.iso.datetime({ message: "timestamps must be ISO 8601 UTC" }),
});

/**
 * Version 4 envelope (BC-17.2: the styling foundation; formatRevision 0;
 * BC-17.5.2: formatRevision 1, component-root identity).
 * Earlier formats are migrated to this one before validation (format 3
 * added accessibility fields and component markers, format 2 optional
 * spacing sides). A new format version or revision updates this schema.
 */
export const projectFileV4Schema = z.strictObject({
  format: z.literal(PROJECT_FILE_FORMAT),
  formatVersion: z.literal(CURRENT_PROJECT_FORMAT_VERSION),
  formatRevision: z.literal(CURRENT_PROJECT_FORMAT_REVISION),
  project: projectMetadataSchema,
  document: editorElementNodeSchema,
});

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
function assertSameType<Condition extends true>(): Condition | undefined {
  return undefined;
}
assertSameType<Equal<z.infer<typeof projectMetadataSchema>, ProjectMetadata>>();
assertSameType<Equal<z.infer<typeof projectFileV4Schema>, ProjectFile>>();
