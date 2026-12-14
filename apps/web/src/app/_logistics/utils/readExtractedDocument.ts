import type { z } from 'zod';

import parseLooseNumber from './parseLooseNumber';

type Container = Record<string | number, unknown>;

const dropNulls = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(dropNulls);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).filter(([, v]) => v !== null).map(([k, v]) => [k, dropNulls(v)]),
    );
  }
  return value;
};

const parentOf = (root: unknown, path: PropertyKey[]) => {
  let node = root;
  for (const key of path.slice(0, -1)) {
    if (!node || typeof node !== 'object') return null;
    node = (node as Container)[key as string | number];
  }
  return node && typeof node === 'object' ? (node as Container) : null;
};

/**
 * Turn what the model wrote into the extraction schema, field by field
 *
 * One unreadable value used to throw the whole document away ("response did
 * not match schema"): a vintage of "NV", an amount printed "1.852,50", or a
 * null in an optional field. Here nulls are dropped, numbers written as text
 * are read as the invoice printed them, and any field still out of shape is
 * left empty, so every other line and figure survives.
 *
 * @example
 *   readExtractedDocument({ lineItems: [{ vintage: 'NV', total: '17.640,00' }] }, schema);
 *   // { data: { lineItems: [{ total: 17640 }] }, dropped: ['lineItems.0.vintage'] }
 *
 * @param raw - The model's answer, unvalidated
 * @param schema - The schema the answer should match
 * @returns The valid data, and the paths of any fields that had to be left empty
 */
const readExtractedDocument = <T extends z.ZodType>(raw: unknown, schema: T) => {
  const value = dropNulls(raw);
  const dropped: string[] = [];

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const parsed = schema.safeParse(value);
    if (parsed.success) return { data: parsed.data as z.infer<T>, dropped };

    let changed = false;
    for (const issue of parsed.error.issues) {
      const parent = parentOf(value, issue.path);
      const key = issue.path[issue.path.length - 1];
      if (!parent || key === undefined) continue;
      const current = parent[key as string | number];
      const asNumber =
        issue.code === 'invalid_type' && issue.expected === 'number' && typeof current === 'string'
          ? parseLooseNumber(current)
          : null;
      if (asNumber !== null) {
        parent[key as string | number] = asNumber;
      } else if (Array.isArray(parent)) {
        // A whole row out of shape; removing it shifts the rest, so re-check from the top
        parent.splice(Number(key), 1);
        dropped.push(issue.path.join('.'));
        changed = true;
        break;
      } else {
        delete parent[key as string | number];
        dropped.push(issue.path.join('.'));
      }
      changed = true;
    }
    if (!changed) break;
  }

  // Nothing could be salvaged at the top level; let the caller report it
  return { data: null, dropped };
};

export default readExtractedDocument;
