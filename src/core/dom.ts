/**
 * Local DOM adapter for the fixed selectors used by this server: a small,
 * jQuery-style query object covering only the methods the analysers call.
 */

import { compile } from "css-select";
import { cloneNode, hasChildren, isTag, type AnyNode, type Element } from "domhandler";
import { findAll, removeElement, textContent } from "domutils";
import { parseDocument } from "htmlparser2";
import { parse, serialize } from "parse5";
import { adapter, type Htmlparser2TreeAdapterMap } from "parse5-htmlparser2-tree-adapter";

export interface LoadOptions {
  /** Parse as XML: case-sensitive names, CDATA, no implied HTML structure. */
  xmlMode?: boolean;
}

/** An ordered list of nodes. Single-value getters read the first one. */
class Selection {
  constructor(
    private readonly nodes: readonly AnyNode[],
    private readonly xmlMode: boolean,
  ) {}

  get length(): number {
    return this.nodes.length;
  }

  toArray(): AnyNode[] {
    return [...this.nodes];
  }

  each(callback: (index: number, node: AnyNode) => void): this {
    this.nodes.forEach((node, index) => callback(index, node));
    return this;
  }

  first(): Selection {
    return this.with(this.nodes.slice(0, 1));
  }

  /** Descendants matching `selector`, without duplicates when nodes are nested. */
  find(selector: string): Selection {
    const found = new Set<Element>();
    for (const node of this.nodes) {
      if (!hasChildren(node)) continue;
      const matches = compile<AnyNode, Element>(selector, { xmlMode: this.xmlMode }, node);
      // Not css-select's own selectAll: that one skips <template> contents,
      // which the analysers have always counted.
      for (const element of findAll(matches, node.children)) found.add(element);
    }
    return this.with([...found]);
  }

  /** Direct children of every node, text and comments included. */
  contents(): Selection {
    return this.with(this.nodes.flatMap((node): AnyNode[] => (hasChildren(node) ? node.children : [])));
  }

  attr(name: string): string | undefined {
    const node = this.nodes[0];
    // hasOwn: a cloned element's attribs inherit from Object.prototype.
    return node && isTag(node) && Object.hasOwn(node.attribs, name) ? node.attribs[name] : undefined;
  }

  /** Concatenated text of every node. domutils walks the tree iteratively. */
  text(): string {
    return textContent([...this.nodes]);
  }

  /** Inner HTML of the first node. HTML documents only: XML is never serialized here. */
  html(): string | null {
    const node = this.nodes[0];
    if (!node || !hasChildren(node)) return null;
    return serialize<Htmlparser2TreeAdapterMap>(node, { treeAdapter: adapter });
  }

  /** Deep copy, so callers can remove nodes without touching the shared tree. */
  clone(): Selection {
    return this.with(this.nodes.map((node) => cloneNode(node, true)));
  }

  /** Detach every node from its tree. */
  remove(): this {
    for (const node of this.nodes) removeElement(node);
    return this;
  }

  private with(nodes: readonly AnyNode[]): Selection {
    return new Selection(nodes, this.xmlMode);
  }
}

/**
 * Parse a document and return its query function: `$("selector")` searches the
 * whole document, `$(node)` wraps a node, `$.root()` is the document itself.
 */
export function load(html: string, options: LoadOptions = {}) {
  const xmlMode = options.xmlMode ?? false;
  const document = xmlMode
    ? parseDocument(html, { xmlMode })
    : parse<Htmlparser2TreeAdapterMap>(html, { treeAdapter: adapter });
  const root = new Selection([document], xmlMode);

  const query = (target: string | AnyNode): Selection =>
    typeof target === "string" ? root.find(target) : new Selection([target], xmlMode);

  return Object.assign(query, { root: () => root });
}

export type Query = ReturnType<typeof load>;
