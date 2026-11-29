import { type ComponentProps, useLayoutEffect, useRef } from "react";

/**
 * The description box: 6 rows, growing with its text to half the rail's height, then scrolling.
 * Dragging its corner sets the height by hand, and the box stops growing until it is reopened.
 */
export function DescriptionBox({
  value,
  ...props
}: ComponentProps<"textarea"> & { value: string }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const fitted = useRef<string>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: refit whenever the text changes
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || (fitted.current !== undefined && element.style.height !== fitted.current))
      return;
    element.style.height = "";
    const rows = element.offsetHeight;
    const border = element.offsetHeight - element.clientHeight;
    const rail = element.closest(".studio-rail")?.clientHeight ?? Number.POSITIVE_INFINITY;
    element.style.height = `${Math.max(rows, Math.min(element.scrollHeight + border, rail / 2))}px`;
    fitted.current = element.style.height;
  }, [value]);
  return <textarea ref={box} rows={6} value={value} {...props} />;
}
