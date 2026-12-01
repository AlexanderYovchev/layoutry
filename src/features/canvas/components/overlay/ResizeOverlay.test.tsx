import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ResizeOverlay } from "./ResizeOverlay";

const rect = { top: 0, left: 0, width: 200, height: 100 };
const canvasRootRef = { current: document.createElement("div") };

describe("ResizeOverlay", () => {
  it("renders resize handles for a resizable node (container)", () => {
    render(
      <ResizeOverlay node={{ id: "section-1", tag: "section" }} rect={rect} canvasRootRef={canvasRootRef} />,
    );

    expect(document.querySelector('[data-resize-handle="e"]')).toBeInTheDocument();
  });

  it("renders resize handles for a resizable node (image)", () => {
    render(
      <ResizeOverlay node={{ id: "image-1", tag: "img" }} rect={rect} canvasRootRef={canvasRootRef} />,
    );

    expect(document.querySelector('[data-resize-handle="e"]')).toBeInTheDocument();
  });

  it("renders resize handles for a text element (heading) — universal resize, Checkpoint 3.4.3", () => {
    render(
      <ResizeOverlay node={{ id: "heading-1", tag: "h1" }} rect={rect} canvasRootRef={canvasRootRef} />,
    );

    expect(document.querySelectorAll("[data-resize-handle]")).toHaveLength(8);
  });

  it("renders resize handles for a paragraph", () => {
    render(<ResizeOverlay node={{ id: "p-1", tag: "p" }} rect={rect} canvasRootRef={canvasRootRef} />);

    expect(document.querySelectorAll("[data-resize-handle]")).toHaveLength(8);
  });

  it("renders resize handles for a button", () => {
    render(
      <ResizeOverlay node={{ id: "button-1", tag: "button" }} rect={rect} canvasRootRef={canvasRootRef} />,
    );

    expect(document.querySelectorAll("[data-resize-handle]")).toHaveLength(8);
  });

  it("renders nothing for the document root", () => {
    const { container } = render(
      <ResizeOverlay node={{ id: "page-root", tag: "page" }} rect={rect} canvasRootRef={canvasRootRef} />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing for the body wrapper", () => {
    const { container } = render(
      <ResizeOverlay node={{ id: "body-1", tag: "body" }} rect={rect} canvasRootRef={canvasRootRef} />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it("passes the node's current offsetX/offsetY through to the handles' start snapshot", () => {
    // Indirectly verified via a real drag in ResizeHandles.test.tsx; here
    // we just confirm a node with existing dimensions still renders handles.
    render(
      <ResizeOverlay
        node={{
          id: "section-1",
          tag: "section",
          size: { width: { value: 300, unit: "px" }, height: { value: 150, unit: "px" } }, flowOffset: { x: -40, y: 0 },
        }}
        rect={rect}
        canvasRootRef={canvasRootRef}
      />,
    );

    expect(document.querySelectorAll("[data-resize-handle]")).toHaveLength(8);
  });
});

describe("ResizeOverlay — Free layout (Checkpoint 3.4.4)", () => {
  it("renders FreeChildResizeHandles (still 8 handles) for a Free child with a freeLayout", () => {
    render(
      <ResizeOverlay
        node={{ id: "image-1", tag: "img", freeLayout: { x: 16, y: 16, width: 100, height: 80 } }}
        rect={rect}
        canvasRootRef={canvasRootRef}
        parentLayoutMode="free"
      />,
    );

    expect(document.querySelectorAll("[data-resize-handle]")).toHaveLength(8);
  });

  it("falls back to Flow's ResizeHandles when parentLayoutMode is 'free' but the node has no freeLayout yet", () => {
    render(
      <ResizeOverlay
        node={{ id: "image-1", tag: "img" }}
        rect={rect}
        canvasRootRef={canvasRootRef}
        parentLayoutMode="free"
      />,
    );

    expect(document.querySelectorAll("[data-resize-handle]")).toHaveLength(8);
  });

  it("still renders nothing for a non-resizable node even when parentLayoutMode is 'free'", () => {
    const { container } = render(
      <ResizeOverlay
        node={{ id: "page-root", tag: "page" }}
        rect={rect}
        canvasRootRef={canvasRootRef}
        parentLayoutMode="free"
      />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
