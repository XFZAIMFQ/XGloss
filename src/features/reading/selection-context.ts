import { buildTextFragmentFromContext } from '../../domain/text-fragment'
import { contextAround } from '../../domain/vocabulary'

export interface SelectionSnippet {
    context: string
    textFragment?: string
}

// A PDF page may have thousands of word/space nodes. Start at the actual
// occurrence, so later occurrences keep their own sentence within a fixed budget.
export function pdfSelectionContext(range: Range, selected: string, layer: Element): string {
    const { startContainer: start, endContainer: end, startOffset, endOffset } = range
    if (!(start instanceof Text) || !(end instanceof Text) || !layer.contains(end)) return selected
    const walker = layer.ownerDocument.createTreeWalker(layer, NodeFilter.SHOW_TEXT)
    let before = start.data.slice(Math.max(0, startOffset - 500), startOffset)
    let after = end.data.slice(endOffset, endOffset + 500)
    walker.currentNode = start
    for (let i = 0; i < 128 && before.length < 500; i++) {
        const node = walker.previousNode()
        if (!node) break
        before = (node.nodeValue ?? '').slice(-500) + ' ' + before
    }
    walker.currentNode = end
    for (let i = 0; i < 128 && after.length < 500; i++) {
        const node = walker.nextNode()
        if (!node) break
        after += ' ' + (node.nodeValue ?? '').slice(0, 500)
    }
    return contextAround(before + selected + after, selected, 1000, before.length)
}

export function selectionContextWithFragment(
    range: Range,
    selected: string,
    block?: Element | null,
    separator = '',
): SelectionSnippet {
    const start = range.startContainer
    if (!(start instanceof Text)) return { context: '' }
    return contextWithFragmentAt(start, range.startOffset, selected, block, separator)
}

export function contextAt(
    start: Text,
    offset: number,
    selected: string,
    block = start.parentElement?.closest('p,li,th,td,blockquote,h1,h2,h3,h4,h5,h6'),
    separator = '',
): string {
    return contextWithFragmentAt(start, offset, selected, block, separator).context
}

export function contextWithFragmentAt(
    start: Text,
    offset: number,
    selected: string,
    block = start.parentElement?.closest('p,li,th,td,blockquote,h1,h2,h3,h4,h5,h6'),
    separator = '',
): SelectionSnippet {
    if (block) {
        const nodes = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT)
        let content = ''
        let position: number | undefined
        for (let count = 0; count < 128 && content.length < 6000; count++) {
            const node = nodes.nextNode()
            if (!node) break
            if (content) content += separator
            if (node === start) position = content.length + offset
            content += (node.nodeValue ?? '').slice(0, 6000 - content.length)
        }
        if (position !== undefined && position < content.length) {
            return {
                context: contextAround(content, selected, 1000, position),
                textFragment: buildTextFragmentFromContext(content, selected, position),
            }
        }
    }
    const from = Math.max(0, offset - 500)
    const slice = start.data.slice(from, offset + selected.length + 500)
    const relativeOffset = offset - from
    return {
        context: contextAround(slice, selected, 1000, relativeOffset),
        textFragment: buildTextFragmentFromContext(slice, selected, relativeOffset),
    }
}
