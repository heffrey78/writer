import { Download } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useNotice } from "../novel/notice.tsx";
import { MENU_ITEM } from "../layout.tsx";
import { Button } from "../ui/button.tsx";

export interface Exported {
  name: string;
  svg: () => string;
  mermaid?: (() => string) | undefined;
}

/**
 * Take a diagram out of Writer: as an SVG file, and as Mermaid text where the diagram can be said
 * in it. Both come from the same renderers as the snapshots on github.com, for what the page shows.
 */
export function ExportMenu(props: Exported) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button size="sm">
          <Download className="size-4" aria-hidden /> Export
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={document.getElementById("main")}>
        <DropdownMenu.Content align="end" className="z-50 min-w-48 rounded-md border border-rule bg-raised p-1 text-ink shadow-lg">
          <ExportItems {...props} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** Its items, for a page's own menu too. */
export function ExportItems({ name, svg, mermaid }: Exported) {
  const show = useNotice((n) => n.show);
  const save = (text: string, type: string, file: string) => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = file;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(mermaid!());
      show({ message: "Copied the diagram as Mermaid: paste it into a ```mermaid block on GitHub." });
    } catch {
      show({ message: "Couldn't copy to the clipboard." });
    }
  };
  return (
    <>
      <DropdownMenu.Item className={MENU_ITEM} onSelect={() => save(svg(), "image/svg+xml", `${name}.svg`)}>
        Download SVG
      </DropdownMenu.Item>
      {mermaid && (
        <>
          <DropdownMenu.Item className={MENU_ITEM} onSelect={() => save(mermaid(), "text/vnd.mermaid", `${name}.mmd`)}>
            Download Mermaid (.mmd)
          </DropdownMenu.Item>
          <DropdownMenu.Item className={MENU_ITEM} onSelect={() => void copy()}>
            Copy Mermaid
          </DropdownMenu.Item>
        </>
      )}
    </>
  );
}
