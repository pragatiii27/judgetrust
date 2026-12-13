import { href } from "@/lib/api";
import { toast } from "@/stores/toast";

/** Opens the browser's print dialog for a report, so it can be saved as a PDF. The report loads in a
 *  hidden frame (same site) and is printed from there; reports themselves carry no script. */
export function printReport(path: string) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  const cleanup = () => setTimeout(() => frame.remove(), 1000);
  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win || !frame.contentDocument?.body?.childElementCount) {
      toast.error("Couldn't load the report to print. Try opening it instead.");
      cleanup();
      return;
    }
    win.addEventListener("afterprint", cleanup, { once: true });
    win.focus();
    win.print();
    setTimeout(() => frame.remove(), 60_000); // in case afterprint never fires
  };
  frame.src = href(`${path}${path.includes("?") ? "&" : "?"}inline=true`);
  document.body.appendChild(frame);
}
