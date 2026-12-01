(() => {
  function choosePlacement(options) {
    const { selection, card, viewport } = options;
    const gap = options.gap ?? 8;
    const margin = options.margin ?? 8;
    const minHeight = options.minHeight ?? 160;

    const width = Math.min(card.width, viewport.width - margin * 2);
    const height = Math.min(card.height, viewport.height - margin * 2);
    if (!(width > 0) || !(height > 0)) return null;

    const maxLeft = Math.max(margin, viewport.width - width - margin);
    const maxTop = Math.max(margin, viewport.height - height - margin);
    const clampLeft = (value) => Math.min(Math.max(margin, value), maxLeft);
    const clampTop = (value) => Math.min(Math.max(margin, value), maxTop);

    if (selection.bottom + gap + height <= viewport.height - margin) {
      return { side: "below", left: clampLeft(selection.left), top: selection.bottom + gap, maxHeight: null };
    }

    if (selection.right + gap + width <= viewport.width - margin) {
      return { side: "right", left: selection.right + gap, top: clampTop(selection.top), maxHeight: null };
    }

    const aboveTop = selection.top - gap - height;
    if (aboveTop >= margin) {
      return { side: "above", left: clampLeft(selection.left), top: aboveTop, maxHeight: null };
    }

    const spaceBelow = viewport.height - margin - (selection.bottom + gap);
    const spaceAbove = selection.top - gap - margin;
    const belowFits = spaceBelow >= minHeight;
    const aboveFits = spaceAbove >= minHeight;

    if (belowFits || aboveFits) {
      const useBelow = belowFits && (!aboveFits || spaceBelow >= spaceAbove);
      if (useBelow) {
        return { side: "below", left: clampLeft(selection.left), top: selection.bottom + gap, maxHeight: spaceBelow };
      }
      return { side: "above", left: clampLeft(selection.left), top: margin, maxHeight: spaceAbove };
    }

    const useBelow = spaceBelow >= spaceAbove;
    return {
      side: useBelow ? "below" : "above",
      left: clampLeft(selection.left),
      top: useBelow ? Math.min(selection.bottom + gap, maxTop) : clampTop(selection.top - gap - height),
      maxHeight: null
    };
  }

  globalThis.__gxcPlacement = { choosePlacement };
})();
