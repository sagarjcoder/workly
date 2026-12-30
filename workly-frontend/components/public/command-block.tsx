"use client";

import { toast } from "sonner";

export function CommandBlock({ children }: { children: string }) {
  const copy = () => {
    const blocked = () => toast.error("Your browser blocked the clipboard. Select the text instead.");
    if (navigator.clipboard) navigator.clipboard.writeText(children).then(() => toast("Command copied"), blocked);
    else blocked();
  };
  return (
    <div className="relative">
      <pre className="max-sm:pt-12 sm:pr-20"><code>{children}</code></pre>
      <button className="absolute top-2.5 right-2.5 rounded bg-[#1a333e] px-2.5 py-1 font-medium text-[#9fdcef]" onClick={copy}>
        Copy
      </button>
    </div>
  );
}
