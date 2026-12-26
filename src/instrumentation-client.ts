/**
 * Runs in the browser before the app starts.
 *
 * Page translators (Google Translate, and extensions like it) replace
 * text nodes with their own elements. React still holds the originals, so
 * its next update asks the DOM to insert before, or remove, a node that
 * is no longer there. The browser throws and the whole page is replaced
 * by the error screen (issues #58 and #63).
 *
 * Turning translation off would fix the crash by taking translation away
 * from people who need it. So these two calls cope with a moved node
 * instead: the worst case is one stale piece of text.
 */
if (typeof Node === "function" && Node.prototype) {
  const removeChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child.parentNode !== this) {
      console.warn("[dom] a browser extension moved an element; skipped removing it");
      return child;
    }
    return removeChild.call(this, child) as T;
  };

  const insertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function <T extends Node>(
    this: Node,
    node: T,
    ref: Node | null,
  ): T {
    if (ref && ref.parentNode !== this) {
      console.warn("[dom] a browser extension moved an element; added at the end instead");
      return insertBefore.call(this, node, null) as T;
    }
    return insertBefore.call(this, node, ref) as T;
  };
}

export {};
