import type { Parent, Root, RootContent } from 'mdast'

export interface InlineCitation {
  href: string
  title: string
}

export function remarkChatCitations(
  citations: ReadonlyMap<number, InlineCitation>,
  showSourceNotice = false
) {
  return (tree: Root) => {
    let hasCitation = false

    function replaceText(parent: Parent) {
      parent.children = parent.children.flatMap((node): RootContent[] => {
        if (node.type !== 'text') {
          if ('children' in node && node.type !== 'link' && node.type !== 'linkReference') {
            replaceText(node)
          }
          return [node]
        }

        const parts: RootContent[] = []
        let end = 0
        for (const match of node.value.matchAll(/\[([1-9]\d*)\]/g)) {
          const citation = citations.get(Number(match[1]))
          if (!citation) continue

          hasCitation = true
          const index = match.index ?? 0
          if (index > end) parts.push({ type: 'text', value: node.value.slice(end, index) })
          parts.push({
            type: 'link',
            url: citation.href,
            title: citation.title,
            children: [{ type: 'text', value: match[0] }],
          })
          end = index + match[0].length
        }

        if (end === 0) return [node]
        if (end < node.value.length) parts.push({ type: 'text', value: node.value.slice(end) })
        return parts
      })
    }

    if (citations.size > 0) replaceText(tree)

    if (showSourceNotice && !hasCitation && tree.children.length > 0) {
      tree.children.push({
        type: 'paragraph',
        children: [{
          type: 'emphasis',
          children: [{
            type: 'text',
            value: 'No supporting sources cited. This answer may draw on general model knowledge.',
          }],
        }],
      })
    }
  }
}
