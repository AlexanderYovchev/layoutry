import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DocumentNodeRenderer } from "@/features/canvas/components/document/DocumentNodeRenderer";
import type { EditorElementNode } from "@/features/editor/types/document";
import { buildExportDocument } from "@/features/export/utils/buildExportDocument";
import { printExportHtml } from "@/features/export/utils/printExportHtml";

/*
 * BC-17.4 — the HTML dir attribute (Language & direction, P-2) renders the
 * same on the Canvas/Preview and in the export: the attribute itself, never
 * a CSS direction declaration; unset renders nothing; not on svg (SVG text
 * uses its own direction).
 */

const root: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    { id: "rtl", tag: "p", text: "שלום", htmlId: "rtl", dir: "rtl" },
    { id: "auto", tag: "section", htmlId: "auto", dir: "auto", children: [] },
    { id: "none", tag: "p", text: "x", htmlId: "none" },
  ],
};

describe("dir attribute", () => {
  it("renders on the Canvas exactly as authored", () => {
    const { container } = render(
      <DocumentNodeRenderer
        node={root}
        parentId={null}
        parentLayoutMode="flow"
        parentFlowDisplay="block"
      />,
    );
    expect(container.querySelector("#rtl")?.getAttribute("dir")).toBe("rtl");
    expect(container.querySelector("#auto")?.getAttribute("dir")).toBe("auto");
    expect(container.querySelector("#none")?.hasAttribute("dir")).toBe(false);
  });

  it("is exported as the attribute, never as CSS", () => {
    const built = buildExportDocument(root);
    if (!built.ok) throw new Error(JSON.stringify(built.diagnostics));
    const html = printExportHtml(
      built.document,
      {
        title: "dir",
        lang: "en",
        stylesheet: { kind: "linked", href: "styles.css" },
      },
      [],
    );
    expect(html).toMatch(
      /<p[^>]*id="rtl"[^>]*dir="rtl"|<p[^>]*dir="rtl"[^>]*id="rtl"/,
    );
    expect(html).toMatch(/dir="auto"/);
    expect(html).not.toMatch(/id="none"[^>]*dir=/);
    expect(html).not.toMatch(/direction:/);
  });

  it("is not printed on svg", () => {
    const built = buildExportDocument({
      id: "page-root",
      tag: "page",
      children: [{ id: "g", tag: "svg", htmlId: "g", dir: "rtl" }],
    });
    if (!built.ok) throw new Error(JSON.stringify(built.diagnostics));
    expect(
      printExportHtml(
        built.document,
        {
          title: "dir",
          lang: "en",
          stylesheet: { kind: "linked", href: "styles.css" },
        },
        [],
      ),
    ).not.toMatch(/dir="rtl"/);
  });
});
